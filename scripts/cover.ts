// Renders docs/cover.png (1800x1000) for the README: wordmark, pitch, today's danger, and a 2x crop of the live board.
// Needs `npm start` on :3104. Usage: npx tsx scripts/cover.ts
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Board } from "../src/lib/types";

const BASE = process.env.SHOTS_BASE || "http://localhost:3104";
const root = process.cwd();
const board = JSON.parse(readFileSync(path.join(root, "data/store/board/latest.json"), "utf8")) as Board;
const LABEL: Record<string, string> = { low: "Low", moderate: "Moderate", high: "High", veryhigh: "Very High", extreme: "Extreme" };

async function main() {
  mkdirSync(path.join(root, "docs"), { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: "light", reducedMotion: "reduce" });
  await ctx.addInitScript(() => {
    try { localStorage.setItem("tbx-theme", "light"); sessionStorage.setItem("tbx-dial", "1"); } catch {}
  });
  await ctx.route("**/api/v1/tick**", (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(BASE + "/", { waitUntil: "networkidle", timeout: 90_000 });
  const crop = await page.locator(".board-wrap").first().screenshot();
  const d = board.danger!;
  const day = new Date(board.at).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const html = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Big+Shoulders:wght@700;800&family=Public+Sans:wght@400;600&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0}
body{width:1800px;height:1000px;background:#e6eae3;font-family:"Public Sans",sans-serif;color:#1f2d26;overflow:hidden;position:relative}
.l{position:absolute;left:96px;top:96px;width:640px}
.mark{display:flex;align-items:center;gap:18px}
.mark svg{width:72px;height:44px}
h1{font-family:"Big Shoulders",sans-serif;font-weight:800;font-size:120px;line-height:.9;letter-spacing:-.005em}
.tag{font-size:34px;line-height:1.3;margin-top:36px;max-width:600px}
.chips{display:flex;flex-wrap:wrap;gap:10px;margin-top:40px}
.chips span{font-size:21px;padding:8px 14px;border:1.5px solid #1f2d26;border-radius:3px}
.today{margin-top:56px;border-top:1.5px solid #1f2d26;padding-top:22px;font-size:24px;color:#56655c;line-height:1.4}
.today b{display:block;font-family:"Big Shoulders",sans-serif;font-weight:800;font-size:64px;line-height:1;color:#a11d18;margin:6px 0 10px}
.today em{font-style:normal;color:#1f2d26}
.shot{position:absolute;left:800px;top:70px;width:1100px;border-radius:4px;box-shadow:0 30px 60px rgba(31,45,38,.18)}
.foot{position:absolute;left:96px;bottom:56px;font-size:19px;color:#56655c}
</style></head><body>
<div class="l">
  <div class="mark"><svg viewBox="0 0 36 22"><path d="M2 20 A16 16 0 0 1 8 8 L18 20 Z" fill="#2f7d3a"/><path d="M8 8 A16 16 0 0 1 18 4 L18 20 Z" fill="#2766a8"/><path d="M18 4 A16 16 0 0 1 28 8 L18 20 Z" fill="#d9b21c"/><path d="M28 8 A16 16 0 0 1 34 20 L18 20 Z" fill="#b7211b"/></svg><h1>Tinderbox</h1></div>
  <p class="tag">Fire-danger ratings for perps on Solana tokens: how little spot it takes to start a liquidation fire.</p>
  <div class="chips"><span>Coingecko derivatives + depth</span><span>Jupiter quote ladders</span><span>Daily root on Solana</span><span>Fire Watch Blink</span></div>
  <p class="today">Danger today, ${day}<b>${LABEL[d.cls]}</b><em>${d.sentence}</em></p>
</div>
<img class="shot" src="data:image/png;base64,${crop.toString("base64")}">
<p class="foot">Long Tail hackathon, Trading and Financial Markets. Data provided by Coingecko.</p>
</body></html>`;
  const tmp = path.join(root, "shots", "cover.html");
  mkdirSync(path.dirname(tmp), { recursive: true });
  writeFileSync(tmp, html);
  const p2 = await (await browser.newContext({ viewport: { width: 1800, height: 1000 }, deviceScaleFactor: 1 })).newPage();
  await p2.goto(pathToFileURL(tmp).href, { waitUntil: "networkidle" });
  await p2.evaluate(() => document.fonts.ready);
  await p2.screenshot({ path: path.join(root, "docs", "cover.png") });
  await browser.close();
  console.log("docs/cover.png");
}
main().catch((e) => { console.error(e); process.exit(1); });
