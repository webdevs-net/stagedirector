import { expect, test } from "@playwright/test";

// Phone width: every main screen fits without sideways scrolling.
for (const path of ["/", "/p/example-org~example-site", "/p/example-org~example-site/review", "/p/example-org~example-site/history", "/p/example-org~example-site/toolbox", "/activity"]) {
  test(`fits a phone: ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
  });
}

// The run panel sits over the bottom of the window; the page leaves that much room below its content,
// so the last button on a page can still be scrolled clear of the panel and clicked.
test("the run panel never covers the last button on a page", async ({ page }) => {
  const MP = "/p/example-org~example-site";
  await page.goto(MP);
  await page.getByRole("button", { name: /Update staging from (the )?main( branch)?/ }).click();
  const win = page.getByRole("complementary", { name: "Runs in progress" });
  await expect(win.getByText(/Updating staging/)).toBeVisible();
  await page.goto(`${MP}/review`);
  await expect(win).toBeVisible();
  const last = page.getByRole("link", { name: "Something's off" });
  await last.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const covered = await last.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !hit || !el.contains(hit);
  });
  expect(covered).toBe(false);
  await win.getByRole("button", { name: "Stop" }).click();
});
