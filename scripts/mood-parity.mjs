#!/usr/bin/env node
/**
 * Pixel parity between the app's mood renderer and the design kit's reference images.
 *   node scripts/mood-parity.mjs <path-to/soundscape-mood-kit-v2> [baseUrl=http://127.0.0.1:3000] [outDir]
 * Opens /lab/mood in Chromium, renders the review sheets (Day/Night) and the 3 album examples × 3 frames ×
 * Day/Night with the app's own code, and writes the PNGs to outDir. Comparison numbers are computed by
 * scripts/mood-parity-compare.py (Pillow), which this script calls when python3 is available.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const [kit, base = "http://127.0.0.1:3000", out = "test-results/mood-parity"] = process.argv.slice(2);
if (!kit) {
  console.error("usage: node scripts/mood-parity.mjs <kit dir> [baseUrl] [outDir]");
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on("pageerror", (e) => console.error("pageerror:", e.message));
await page.goto(`${base}/lab/mood`);
await page.waitForFunction(() => !!window.__moodLab, null, { timeout: 30000 });
const save = (name, dataUrl) => writeFileSync(join(out, name), Buffer.from(dataUrl.split(",")[1], "base64"));
for (const t of ["day", "night"]) {
  save(`orbs-on-${t}.png`, await page.evaluate((th) => window.__moodLab.review(th), t));
  console.log("rendered review", t);
}
for (const t of ["day", "night"]) for (const ex of [1, 2, 3]) for (const [f, file] of [["cover", "cover-1x1"], ["card", "card-9x16"], ["banner", "banner-16x9"]]) {
  save(`${file}-ex${ex}-${t}.png`, await page.evaluate(([fr, e, th]) => window.__moodLab.album(fr, e, th), [f, ex, t]));
}
console.log("rendered album examples");
await browser.close();
try {
  execFileSync("python3", ["-I", new URL("./mood-parity-compare.py", import.meta.url).pathname, kit, out], { stdio: "inherit" });
} catch (e) {
  process.exitCode = 1;
}
