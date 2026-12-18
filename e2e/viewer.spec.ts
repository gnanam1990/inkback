import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function expectNoSidewaysScroll(page: Page) {
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

const readout = (page: Page) => page.locator("#readout-text");
const visibleSlices = (page: Page) => page.locator(".slice-wrap:not([hidden])");

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("opens on the finished receipt with no sideways scroll", async ({ page }) => {
  await expect(page.getByRole("heading", { level: 1 })).toContainText("receipt paper");
  await expect(page.getByText(/Replay · recorded/)).toBeVisible();
  await expect(readout(page)).toHaveText(/Stream closed · receipt cut · blocks printed 5 of 5/);
  await expect(page.locator("#cut")).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("reset, step and replay drive the stream", async ({ page }) => {
  const total = await page.locator(".slice-wrap").count();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(readout(page)).toHaveText(/^Chunk 0 of 38 · 0 of 903 chars · blocks printed 0 of 5$/);
  await expect(visibleSlices(page)).toHaveCount(0);
  await expect(page.getByText("Blank paper: nothing has printed yet.")).toBeVisible();
  await expect(page.locator("#print-head")).toBeVisible();

  for (let i = 0; i < 6; i++) await page.getByRole("button", { name: "Step" }).click();
  await expect(readout(page)).toHaveText(/^Chunk 6 of 38 · 144 of 903 chars · blocks printed 1 of 5$/);
  await expect(page.getByRole("status")).toHaveText(/^Printed title\. Chunk 6 of 38/);
  await expect(page.getByLabel("Stream position")).toHaveAttribute("aria-valuetext", /^Chunk 6 of 38/);
  await expect(page.locator("#just-printed")).toHaveText("Just printed: title");
  await expect(page.locator("#src-chunk")).toHaveClass(/completes/);
  await expect(page.locator('[data-log-step="6"]')).toHaveAttribute("data-state", "new");
  await expect(page.locator('[data-log-step="8"]')).toHaveAttribute("data-state", "waiting");
  await expectNoSidewaysScroll(page);

  await page.getByRole("button", { name: "Play" }).click();
  await expect(readout(page)).toHaveText(/Stream closed/, { timeout: 15_000 });
  await expect(visibleSlices(page)).toHaveCount(total);
  await expect(page.getByRole("button", { name: "Replay" })).toBeVisible();
});

test("the stream position slider jumps to any step", async ({ page }) => {
  await page.getByLabel("Stream position").fill("22");
  await expect(readout(page)).toHaveText(/^Chunk 22 of 38 · 528 of 903 chars · blocks printed 4 of 5$/);
  await expect(page.locator("#just-printed")).toHaveText("Just printed: today");
});

test("shows the read-back and the coverage table with conformance scores", async ({ page }) => {
  await expect(page.getByRole("img", { name: /Simulated phone photo/ })).toBeVisible();
  const readings = page.getByRole("table", { name: "Fields read from the photo" });
  await expect(readings.getByRole("row", { name: /mood select read slow/ })).toBeVisible();
  await expect(readings.getByRole("row", { name: /approve button read ticked/ })).toBeVisible();
  await expect(page.locator(".event pre")).toContainText('"type": "continue_conversation"');

  const coverage = page.getByRole("table", { name: /How each OpenUI component/ });
  await expect(coverage.locator("caption")).toBeVisible();
  await expect(coverage.locator("tbody tr")).toHaveCount(15);
  await expect(page.getByRole("list", { name: "Conformance scores" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText("59/59")).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("conformance stat cards are the same height", async ({ page }) => {
  const heights = await page.locator(".stat").evaluateAll((cards) => cards.map((c) => c.getBoundingClientRect().height));
  expect(heights).toHaveLength(3);
  for (const h of heights) expect(Math.abs(h - heights[0])).toBeLessThanOrEqual(1);
});

test("buttons are at least 44 px tall and show a focus ring", async ({ page }) => {
  for (const name of ["Replay", "Step", "Reset"]) {
    const box = await page.getByRole("button", { name }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByRole("button", { name: "Step" }).focus();
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle);
  expect(outline).toBe("solid");
});

test("the receipt images say what they print", async ({ page }) => {
  await expect(page.getByRole("img", { name: /Block title: Daily standup/ })).toBeAttached();
  await expect(page.getByRole("img", { name: /tick box "Approve today's plan"/ })).toBeAttached();
});

test("has no serious or critical axe issues in the dark scheme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
});

test("has no serious or critical axe issues, at the start and mid-stream", async ({ page }) => {
  const scan = async () => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    return violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.help}`);
  };
  expect(await scan()).toEqual([]);
  await page.getByRole("button", { name: "Reset" }).click();
  for (let i = 0; i < 20; i++) await page.getByRole("button", { name: "Step" }).click();
  expect(await scan()).toEqual([]);
});
