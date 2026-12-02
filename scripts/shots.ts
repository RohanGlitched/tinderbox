// Screenshots of the key screens at 1440 and 390, light and dark, into shots/ (gitignored).
// Also fails any page that scrolls sideways at 390. Needs `npm start` on :3104.
// Usage: npm run shots [-- /path ...]
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import path from "node:path";

const BASE = process.env.SHOTS_BASE || "http://localhost:3104";
const PAGES = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["/", "/m/fight", "/m/dogwifcoin", "/spark?coin=popcat", "/cases/jellyjelly", "/record", "/docs/model", "/watch", "/pricing"];
const WIDTHS = [1440, 390];
const THEMES = ["light", "dark"] as const;
const OUT = path.join(process.cwd(), "shots");

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const problems: string[] = [];
  for (const theme of THEMES) {
    for (const w of WIDTHS) {
      const ctx = await browser.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, colorScheme: theme, deviceScaleFactor: 1, reducedMotion: "reduce" });
      await ctx.addInitScript((t) => {
        try {
          localStorage.setItem("tbx-theme", t);
          sessionStorage.setItem("tbx-dial", "1");
        } catch {}
      }, theme);
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      for (const p of PAGES) {
        const res = await page.goto(BASE + p, { waitUntil: "networkidle", timeout: 60_000 });
        await page.waitForTimeout(400);
        const name = `${(p.replace(/[/?=&]+/g, "_").replace(/^_|_$/g, "") || "home")}-${w}-${theme}.png`;
        await page.screenshot({ path: path.join(OUT, name), fullPage: true });
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (res && res.status() >= 400) problems.push(`${p} ${w} ${theme}: HTTP ${res.status()}`);
        if (over > 0) {
          const culprits = await page.evaluate(() =>
            [...document.querySelectorAll("body *")]
              .filter((e) => {
                if (e.getBoundingClientRect().right <= window.innerWidth + 1) return false;
                for (let a = e.parentElement; a; a = a.parentElement) if (getComputedStyle(a).overflowX !== "visible") return false;
                const par = e.parentElement;
                return !par || par.getBoundingClientRect().right <= window.innerWidth + 1;
              })
              .slice(0, 5)
              .map((e) => `${e.tagName.toLowerCase()}.${(e.className || "").toString().split(" ")[0]} "${(e.textContent || "").slice(0, 40)}"`),
          );
          problems.push(`${p} ${w} ${theme}: scrolls sideways by ${over}px (${culprits.join(", ")})`);
        }
        for (const e of errors.splice(0)) problems.push(`${p} ${w} ${theme}: console ${e.slice(0, 160)}`);
        console.log(`shot ${name}`);
      }
      await ctx.close();
    }
  }
  await browser.close();
  if (problems.length) {
    console.log("\nproblems:");
    for (const p of problems) console.log("  " + p);
    process.exitCode = 1;
  } else console.log("\nno sideways scroll, no console errors");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
