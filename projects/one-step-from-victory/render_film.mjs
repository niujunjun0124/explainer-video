import path from "node:path";
import { renderExplainer } from "../../core/render/render-video.mjs";

const projectDir = path.resolve("projects/one-step-from-victory");
const outMp4 = path.join(projectDir, "out/one-step-from-victory-16x9.mp4");
const audioPath = path.join(projectDir, "out/master_audio.wav");

console.log("Starting deterministic 1080p render (93.73s @ 30fps = 2812 frames)...");
const t0 = Date.now();
const res = await renderExplainer({
  target: "projects/one-step-from-victory/index.html",
  aspect: "16:9",
  fps: 30,
  duration: 93.73,
  outMp4,
  audioPath,
});
const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
console.log(JSON.stringify({ ok: true, elapsedSec: Number(elapsed), ...res }, null, 2));
