#!/usr/bin/env python3
"""
Pure-stdlib + FFmpeg cinematic audio master for 'one-step-from-victory':
Blends bgm/nomol.mp3 with beat-locked procedural Foley SFX and masters to -14 LUFS.
"""
import math
import os
import random
import struct
import subprocess
import sys
import wave

SR = 48000
DURATION = 93.73

EVENTS = [
    (0.35,  "sub_drop",   0.36),
    (8.10,  "war_drum",   0.28),
    (9.55,  "war_drum",   0.28),
    (11.00, "war_drum",   0.30),
    (13.55, "riser",      0.22),
    (13.95, "sub_drop",   0.44),
    (21.70, "sword_ring", 0.36),
    (23.70, "sub_drop",   0.42),
    (29.80, "war_drum",   0.34),
    (30.65, "war_drum",   0.36),
    (31.05, "whoosh",     0.28),
    (46.30, "paper_flip", 0.34),
    (46.32, "sub_drop",   0.38),
    (53.05, "war_drum",   0.42),
    (53.40, "sword_ring", 0.32),
    (53.90, "sub_drop",   0.42),
    (54.70, "whoosh",     0.30),
    (62.85, "war_drum",   0.46),
    (63.30, "war_drum",   0.44),
    (63.80, "war_drum",   0.44),
    (64.30, "sub_drop",   0.46),
    (67.20, "paper_flip", 0.34),
    (77.60, "sub_drop",   0.48),
    (79.80, "war_drum",   0.36),
    (81.80, "war_drum",   0.36),
    (83.60, "whoosh",     0.34),
    (85.60, "sub_drop",   0.38),
    (91.80, "sub_drop",   0.52),
]


def synth_sfx(kind: str, seed: int) -> list:
    rng = random.Random(seed)
    out = []
    if kind == "sub_drop":
        n = int(1.35 * SR)
        phase = 0.0
        for i in range(n):
            t = i / SR
            env = min(1.0, t / 0.015) * math.exp(-t * 3.1)
            freq = 34.0 + 58.0 * math.exp(-t * 7.5)
            phase += 2.0 * math.pi * freq / SR
            v = (math.sin(phase) * 0.85 + math.sin(phase * 2.0) * 0.18) * env
            out.append(v)
    elif kind == "war_drum":
        n = int(0.85 * SR)
        phase = 0.0
        lp = 0.0
        for i in range(n):
            t = i / SR
            env = min(1.0, t / 0.005) * math.exp(-t * 5.2)
            freq = 56.0 + 95.0 * math.exp(-t * 18.0)
            phase += 2.0 * math.pi * freq / SR
            noise = (rng.random() * 2.0 - 1.0)
            lp = lp * 0.82 + noise * 0.18
            hit = lp * math.exp(-t * 36.0) * 0.75
            body = (math.sin(phase) + 0.32 * math.sin(phase * 1.58)) * env
            out.append(0.75 * body + 0.45 * hit)
    elif kind == "sword_ring":
        n = int(1.15 * SR)
        for i in range(n):
            t = i / SR
            env = min(1.0, t / 0.008) * math.exp(-t * 3.8)
            scrape = (rng.random() * 2.0 - 1.0) * math.exp(-t * 28.0) * 0.25
            ring = (
                0.45 * math.sin(2.0 * math.pi * 1980.0 * t)
                + 0.30 * math.sin(2.0 * math.pi * 3140.0 * t)
                + 0.20 * math.sin(2.0 * math.pi * 4670.0 * t)
            ) * env
            out.append(0.55 * ring + scrape)
    elif kind == "whoosh":
        n = int(0.95 * SR)
        lp1 = 0.0
        lp2 = 0.0
        for i in range(n):
            t = i / SR
            u = t / 0.95
            env = math.sin(math.pi * u) ** 1.6
            alpha = 0.04 + 0.22 * math.sin(math.pi * u)
            raw = rng.random() * 2.0 - 1.0
            lp1 += alpha * (raw - lp1)
            lp2 += (alpha * 0.45) * (lp1 - lp2)
            out.append((lp1 - lp2) * env * 1.6)
    elif kind == "paper_flip":
        n = int(0.32 * SR)
        lp = 0.0
        for i in range(n):
            t = i / SR
            u = t / 0.32
            env = math.sin(math.pi * u) * math.exp(-t * 6.5)
            raw = rng.random() * 2.0 - 1.0
            lp = lp * 0.65 + raw * 0.35
            out.append((raw - lp) * env * 1.1)
    elif kind == "riser":
        n = int(0.45 * SR)
        phase = 0.0
        lp = 0.0
        for i in range(n):
            t = i / SR
            u = t / 0.45
            env = (u ** 2.2) * (1.0 - max(0.0, (u - 0.92) / 0.08))
            freq = 90.0 + 260.0 * (u ** 2)
            phase += 2.0 * math.pi * freq / SR
            raw = rng.random() * 2.0 - 1.0
            lp = lp * 0.85 + raw * 0.15
            out.append((0.45 * math.sin(phase) + 0.55 * lp) * env)
    return out


def main():
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    bgm_path = os.path.join(repo_root, "bgm", "nomol.mp3")
    out_dir = os.path.join(os.path.dirname(__file__), "out")
    os.makedirs(out_dir, exist_ok=True)
    sfx_wav = os.path.join(out_dir, "_sfx_tmp.wav")
    master_wav = os.path.join(out_dir, "master_audio.wav")

    total_samples = int(DURATION * SR)
    buf_l = [0.0] * total_samples
    buf_r = [0.0] * total_samples

    for idx, (t_sec, kind, gain) in enumerate(EVENTS):
        clip = synth_sfx(kind, 1000 + idx * 37)
        start = max(0, int(t_sec * SR))
        pan = -0.12 if (idx % 2 == 0) else 0.12
        gl = gain * (1.0 - max(0.0, pan))
        gr = gain * (1.0 - max(0.0, -pan))
        end = min(total_samples, start + len(clip))
        for j in range(start, end):
            v = clip[j - start]
            buf_l[j] += v * gl
            buf_r[j] += v * gr

    # Soft limiter on SFX bus & write 16-bit stereo WAV
    peak = max(1.0, max(abs(x) for x in buf_l), max(abs(x) for x in buf_r))
    scale = 0.92 / peak if peak > 0.92 else 1.0
    raw_bytes = bytearray(total_samples * 4)
    pack_into = struct.pack_into
    for i in range(total_samples):
        il = max(-32767, min(32767, int(buf_l[i] * scale * 32767)))
        ir = max(-32767, min(32767, int(buf_r[i] * scale * 32767)))
        pack_into("<hh", raw_bytes, i * 4, il, ir)

    with wave.open(sfx_wav, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(raw_bytes)

    # Mix bgm/nomol.mp3 (hero presence) + beat-locked Foley SFX -> -14 LUFS broadcast master
    cmd = [
        "ffmpeg", "-y",
        "-i", bgm_path,
        "-i", sfx_wav,
        "-filter_complex",
        "[0:a]aresample=48000,volume=0.92[bgm];"
        "[1:a]volume=0.42[sfx];"
        "[bgm][sfx]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,"
        "loudnorm=I=-14:TP=-1.5:LRA=11[out]",
        "-map", "[out]",
        "-ar", "48000", "-ac", "2",
        "-t", f"{DURATION:.3f}",
        master_wav,
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if os.path.exists(sfx_wav):
        os.unlink(sfx_wav)
    print(f"Master audio generated: {master_wav}")


if __name__ == "__main__":
    main()
