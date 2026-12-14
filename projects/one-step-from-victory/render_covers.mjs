import fs from "node:fs";
import path from "node:path";
import { startStaticServer, REPO_ROOT } from "../../core/render/server.mjs";
import { launchHeadlessBrowser } from "../../core/render/browser.mjs";

const outDir = path.join(REPO_ROOT, "projects/one-step-from-victory/out");
fs.mkdirSync(outDir, { recursive: true });
const srv = await startStaticServer({ rootDir: REPO_ROOT });
const browser = await launchHeadlessBrowser();

try {
  for (const [aspect, w, h, file] of [
    ["16:9", 1920, 1080, "cover-16x9.png"],
    ["9:16", 1080, 1920, "cover-9x16.png"],
  ]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.error("[PAGEERROR]", e.message));
    await page.goto(`${srv.baseUrl}/projects/one-step-from-victory/cover.html?aspect=${aspect}`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => window.COVER_READY === true, null, { timeout: 15000 });
    const outPath = path.join(outDir, file);
    await page.screenshot({ path: outPath, type: "png" });
    console.log("Saved:", outPath);
    await ctx.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
