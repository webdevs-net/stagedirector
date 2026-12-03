// Captures the README screenshots from the demo-mode dashboard (sample data).
// Usage: start `STAGEDIRECTOR_DEV_LOGIN=demo npx next dev -p 53110` without
// GitHub credentials, then `node scripts/screenshots.mjs [baseUrl]`.
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:53110";
const OUT = "docs/screenshots";
const MP = "/p/example-org~example-site";

const shots = [
  ["home", "/"],
  ["project", MP],
  ["content", `${MP}/content`],
  ["review", `${MP}/review`],
  ["live", `${MP}/live`],
  ["history", `${MP}/history`],
  ["toolbox", `${MP}/toolbox`],
  ["banners", "/banners"],
];

const browser = await chromium.launch();
for (const scheme of ["light", "dark"]) {
const D = scheme === "dark" ? "-dark" : "";
// Push content, all from sample data: rows ticked (with a "will unpublish" group), the result, a failed run, and a queued press.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: scheme });
  await ctx.addInitScript(() => { const s = () => { const st = document.createElement("style"); st.textContent = "nextjs-portal{display:none!important}"; document.head.appendChild(st); }; document.readyState === "loading" ? addEventListener("DOMContentLoaded", s) : s(); });
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1440, height: 1500 }); // tall, so the sticky header stays at the top
  await page.goto(`${BASE}${MP}/content`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Tick all 1$/ }).click(); // the one "will unpublish" row
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/content-review${D}.png` });
  await page.setViewportSize({ width: 1440, height: 1250 });
  await page.goto(`${BASE}${MP}/content?demo=applied`, { waitUntil: "networkidle" });
  await page.screenshot({ path: `${OUT}/content-result${D}.png` });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${BASE}${MP}/content?demo=failed`, { waitUntil: "networkidle" });
  await page.screenshot({ path: `${OUT}/content-failed${D}.png` });
  // Queued: start an update, then press Preview while it runs.
  await page.goto(BASE + MP, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Update staging from (the )?main/ }).click();
  await page.waitForTimeout(1500);
  await page.goto(`${BASE}${MP}/content`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^1\. Preview$/ }).click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/content-queued${D}.png` });
  console.log("saved content-review, content-result, content-failed, content-queued");
  await page.waitForTimeout(25_000); // let the sample runs finish
  await ctx.close();
}
for (const [mode, viewport] of [["", { width: 1440, height: 1000 }], ["-phone", { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: scheme });
  const page = await ctx.newPage();
  // Hide the Next.js dev badge so it does not appear in the pictures.
  await ctx.addInitScript(() => { const s = () => { const st = document.createElement("style"); st.textContent = "nextjs-portal{display:none!important}"; document.head.appendChild(st); }; document.readyState === "loading" ? addEventListener("DOMContentLoaded", s) : s(); });
  for (const [name, path] of shots) {
    await page.goto(BASE + path, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/${name}${D}${mode}.png` });
    console.log("saved", `${name}${D}${mode}.png`);
  }
  // The Overview's Content card on its own (the README shows it).
  await page.goto(BASE + MP, { waitUntil: "networkidle" });
  await page.locator('[aria-labelledby="content-title"]').screenshot({ path: `${OUT}/overview-content${D}${mode}.png` });
  console.log("saved", `overview-content${mode}.png`);
  // A run in progress: press the button, then show the run window over the project.
  await page.goto(BASE + MP, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Update staging from (the )?main/ }).click();
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${OUT}/running${D}${mode}.png` });
  await page.goto(`${BASE}${MP}/updating?stage=staging`, { waitUntil: "networkidle" });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/updating${D}${mode}.png` });
  console.log("saved", `running${mode}.png`, `updating${mode}.png`);
  await ctx.close();
}

}
await browser.close();
