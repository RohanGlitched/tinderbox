// The four README screenshots: first screen of the board, a market page, the record and Fire Watch, light theme, 1440 wide,
// from the live site (or SHOTS_BASE), into docs/img. Usage: SHOTS_BASE=https://... npx tsx scripts/readme-shots.ts
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import path from "node:path";

const BASE = process.env.SHOTS_BASE || "https://tinderbox-six.vercel.app";
const OUT = path.join(process.cwd(), "docs", "img");
const SHOTS: [string, string, number][] = [
  ["/", "board.png", 1100],
  ["/m/fight-2", "market.png", 1500],
  ["/record", "record.png", 1100],
  ["/watch", "watch.png", 900],
];

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("tbx-theme", "light");
      sessionStorage.setItem("tbx-dial", "1");
    } catch {}
  });
  // the screenshots show the sealed snapshot the README describes, so the live price poll (which would add a drift note) is blocked
  await ctx.route("**/api/v1/tick**", (r) => r.abort());
  const page = await ctx.newPage();
  for (const [p, name, h] of SHOTS) {
    await page.goto(BASE + p, { waitUntil: "networkidle", timeout: 60_000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, name), clip: { x: 0, y: 0, width: 1440, height: h } });
    console.log("shot", name);
  }
  await browser.close();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
