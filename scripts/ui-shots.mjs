// Screenshots of the generated viewer for docs/ui/after: run `pnpm viewer` first.
// Usage: node scripts/ui-shots.mjs [out/view/index.html] [docs/ui/after]
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const page = pathToFileURL(resolve(process.argv[2] ?? "out/view/index.html")).href;
const outDir = process.argv[3] ?? "docs/ui/after";
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
for (const [name, width, height] of [["mobile", 375, 812], ["desktop", 1280, 800]]) {
  const tab = await browser.newPage({ viewport: { width, height } });
  await tab.goto(page);
  await tab.waitForTimeout(300);
  await tab.screenshot({ path: `${outDir}/${name}.png` });
  await tab.screenshot({ path: `${outDir}/${name}-full.jpg`, fullPage: true, type: "jpeg", quality: 55 });
  await tab.getByRole("button", { name: "Reset" }).click();
  for (let i = 0; i < 20; i++) await tab.getByRole("button", { name: "Step" }).click();
  await tab.locator("#stream").scrollIntoViewIfNeeded();
  await tab.waitForTimeout(300);
  await tab.screenshot({ path: `${outDir}/${name}-streaming.png` });
  await tab.close();
}
await browser.close();
console.log(`wrote screenshots to ${outDir}`);
