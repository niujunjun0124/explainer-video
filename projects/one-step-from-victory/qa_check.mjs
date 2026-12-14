import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { startStaticServer, REPO_ROOT } from "../../core/render/server.mjs";
import { launchHeadlessBrowser, resolveTargetUrl } from "../../core/render/browser.mjs";

const TARGET = "projects/one-step-from-victory/index.html";
const SAMPLES = [
  1.2, 4.5, 11.8,   // Prologue: Title, Subtitle, 3-Figure Plaques
  16.5, 19.8,       // Xiang Yu: Chu-Han Map + Stat
  22.8,             // Xiang Yu: Portrait Turn
  26.5,             // Xiang Yu: Gaixia Dusk Battlefield
  35.5, 43.0,       // Zhuge Liang: Qinling Plank Road
  50.5,             // Zhuge Liang: Beifa Map
  54.0,             // Zhuge Liang: Jieting Snap
  58.5,             // Zhuge Liang: Wuzhangyuan Falling Star
  65.0,             // Chiang Kai-shek: 1946 4-Beat Intro
  70.5, 75.0,       // Chiang Kai-shek: 1946-1947 Map
  82.5, 84.6,       // Chiang Kai-shek: 3 Campaigns + Dusk Ship
  89.2, 92.2        // Epilogue: 3 Epitaphs + Final Impact
];
const CAPTURE_TIMES = [4.5, 11.8, 19.8, 22.8, 26.5, 35.5, 50.5, 58.5, 65.0, 82.5, 84.6, 89.2, 92.2];

function overlapMetrics(a, b) {
  const ix0 = Math.max(a.x0, b.x0);
  const iy0 = Math.max(a.y0, b.y0);
  const ix1 = Math.min(a.x1, b.x1);
  const iy1 = Math.min(a.y1, b.y1);
  const iw = Math.max(0, ix1 - ix0);
  const ih = Math.max(0, iy1 - iy0);
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const areaA = Math.max(1, (a.x1 - a.x0) * (a.y1 - a.y0));
  const areaB = Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0));
  return inter / Math.min(areaA, areaB);
}

async function main() {
  const outQaDir = path.join(REPO_ROOT, "projects/one-step-from-victory/out/qa");
  fs.mkdirSync(outQaDir, { recursive: true });
  const resolved = resolveTargetUrl(TARGET, "", REPO_ROOT);
  const srv = await startStaticServer({ rootDir: REPO_ROOT, extraMount: resolved.extraMount });
  const browser = await launchHeadlessBrowser();
  const report = { passed: true, aspects: {} };

  try {
    for (const aspect of ["16:9", "9:16"]) {
      const baseW = aspect === "9:16" ? 1080 : 1920;
      const baseH = aspect === "9:16" ? 1920 : 1080;
      const ctx = await browser.newContext({ viewport: { width: baseW, height: baseH }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const pageErrors = [];
      page.on("pageerror", (e) => { pageErrors.push(e.message); console.error("[PAGEERROR]", e.message); });
      page.on("console", (msg) => { if (msg.type() === "error") console.error("[CONSOLE]", msg.text()); });
      page.on("requestfailed", (req) => console.error("[REQFAIL]", req.url(), req.failure()?.errorText));
      await page.goto(`${srv.baseUrl}${resolved.urlPath}?aspect=${encodeURIComponent(aspect)}&capture=1`, {
        waitUntil: "networkidle", timeout: 30000,
      });
      await page.waitForFunction(() => window.READY === true && typeof window.__EXPLAINER_READCHECK__ === "function", null, { timeout: 15000 });

      const issues = [...pageErrors.map((m) => `JS pageerror: ${m}`)];
      const shotPaths = [];
      const t0 = Date.now();
      for (const t of SAMPLES) {
        const snap = await page.evaluate((sec) => window.__EXPLAINER_READCHECK__(sec), t);
        const edgePad = 14;
        for (const box of snap.texts) {
          if (box.alpha < 0.45) continue;
          if (box.x0 < edgePad || box.x1 > snap.width - edgePad || box.y0 < edgePad || box.y1 > snap.height - edgePad) {
            issues.push(`[t=${t}s ${aspect}] Out-of-bounds: "${box.text.slice(0, 32)}" (${box.x0},${box.y0})-(${box.x1},${box.y1})`);
          }
        }
        for (let a = 0; a < snap.texts.length; a++) {
          for (let b = a + 1; b < snap.texts.length; b++) {
            const ta = snap.texts[a], tb = snap.texts[b];
            if (ta.alpha < 0.55 || tb.alpha < 0.55) continue;
            const ratio = overlapMetrics(ta, tb);
            if (ratio > 0.32) {
              issues.push(`[t=${t}s ${aspect}] Collision (${Math.round(ratio * 100)}%): "${ta.text}" vs "${tb.text}"`);
            }
          }
        }
        if (aspect === "16:9" && CAPTURE_TIMES.includes(t)) {
          const p = path.join(outQaDir, `frame_${String(t).replace(".", "_")}.jpg`);
          fs.writeFileSync(p, await page.screenshot({ type: "jpeg", quality: 86 }));
          shotPaths.push(p);
        }
      }
      const msPerFrame = Math.round((Date.now() - t0) / SAMPLES.length);
      let visual = { minStd: 30, maxDiff: 20 };
      if (shotPaths.length >= 2) {
        const py = `
import json, sys, math
from PIL import Image, ImageStat, ImageChops
paths = sys.argv[1:]
imgs = [Image.open(p).convert("L").resize((320, 180)) for p in paths]
stds = [ImageStat.Stat(im).stddev[0] for im in imgs]
diffs = [ImageStat.Stat(ImageChops.difference(imgs[i], imgs[i+1])).mean[0] for i in range(len(imgs)-1)]
print(json.dumps({"minStd": round(min(stds), 2), "maxDiff": round(max(diffs), 2)}))
`;
        visual = JSON.parse(execFileSync("python", ["-c", py, ...shotPaths], { encoding: "utf-8" }).trim());
      }
      if (visual.minStd < 4.5) issues.push(`[${aspect}] Near-uniform frame (std=${visual.minStd})`);
      if (visual.maxDiff < 1.2) issues.push(`[${aspect}] Frozen output (diff=${visual.maxDiff})`);
      if (issues.length) report.passed = false;
      report.aspects[aspect] = { passed: issues.length === 0, msPerFrame, ...visual, issues };
      await ctx.close();
    }
  } finally {
    await browser.close();
    await srv.close();
  }
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
