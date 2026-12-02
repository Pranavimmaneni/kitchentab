import { expect, test, type Page } from "@playwright/test";
import { call, uniqueEmail } from "./fixtures/app";
import { apiSignIn, houseDate } from "./fixtures/household";
import { quietPrompts } from "./fixtures/quiet";

/** Screen 3 on a phone: receipt item names lead with the brand, so the whole name must show. */

async function settle(page: Page): Promise<void> {
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
}

const LONG = "Kirkland Signature Organic Extra Virgin Olive Oil 2 L";

test("SPLIT-11 long receipt item names show in full on the split grid, wrapped, at 390 px [FR-20]", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  await quietPrompts(context);
  const page = await context.newPage();
  await apiSignIn(page, uniqueEmail("pranav"));
  const created = await call<{ house: { id: string } }>(page, "POST", "/houses", {
    name: "Names house",
    roommates: ["Arjun", "Meera", "Kabir"],
    timezone: "America/New_York",
  });
  const bill = await call<{ id: string }>(page, "POST", `/houses/${created.house.id}/bills`, {
    store_name: "Costco",
    purchase_date: await houseDate(page),
  });
  for (const [name, cents] of [
    [LONG, 1899],
    ["Eggs", 549],
  ] as const) {
    await call(page, "POST", `/bills/${bill.id}/items`, {
      name,
      line_total_cents: cents,
      storage: "none",
    });
  }
  await page.goto(`/bills/${bill.id}/split`);
  await settle(page);
  const grid = page.getByRole("grid", { name: "Who's eating what" });
  const name = grid.locator(".kt-split__name", { hasText: LONG });
  await expect(name).toHaveText(LONG);

  // Nothing is cut off: no ellipsis, no hidden overflow, and the name wraps onto more lines.
  const box = await name.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      clipped: el.scrollWidth > el.clientWidth + 1,
      ellipsis: s.textOverflow === "ellipsis",
      lines: Math.round(el.getBoundingClientRect().height / parseFloat(s.lineHeight)),
    };
  });
  expect(box).toMatchObject({ clipped: false, ellipsis: false });
  expect(box.lines).toBeGreaterThan(1);
  // A short name stays on one line, and the page never scrolls sideways.
  const eggs = grid.locator(".kt-split__name", { hasText: "Eggs" });
  const eggLines = await eggs.evaluate((el) =>
    Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
  );
  expect(eggLines).toBe(1);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBeLessThanOrEqual(0);
  // The checkboxes on the wrapped row are still full-size and usable.
  const tick = grid.getByRole("button", { name: `Kabir uses ${LONG}`, exact: true });
  const tickBox = (await tick.boundingBox())!;
  expect(tickBox.width).toBeGreaterThanOrEqual(44);
  await tick.click();
  await expect(tick).toHaveAttribute("aria-pressed", "true");

  await page.screenshot({ path: testInfo.outputPath("split-long-names.png") });
  await context.close();
});
