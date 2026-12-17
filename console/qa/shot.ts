// Chụp một hay nhiều route của console với API giả (hồ sơ dữ liệu của qa/hardData.ts), cả trang, ở các bề ngang cho
// trước. Dùng khi làm giao diện (Task 704): chụp code để đặt cạnh ảnh mockup, gửi chủ shop. Không phải test.
//
//   node qa/shot.ts --route /bo-component --widths 1512,390 --profile thuong --out <thư mục> [--click <bộ chọn CSS>]
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { openQaPage } from "./qaPage.ts";
import { isProfileName } from "./hardData.ts";

const HEIGHT: Record<number, number> = { 390: 844, 360: 780, 1280: 800, 1512: 767 };
const { values } = parseArgs({
  options: {
    route: { type: "string", multiple: true, default: [] },
    widths: { type: "string", default: "1512,390" },
    profile: { type: "string", default: "thuong" },
    out: { type: "string", default: "anh" },
    click: { type: "string", multiple: true, default: [] },
    viewport: { type: "boolean", default: false },
  },
});
const profile = values.profile;
if (!isProfileName(profile)) throw new Error(`hồ sơ lạ: ${profile}`);
const qa = await openQaPage(Number(process.env.CRM_QA_PORT ?? "5153"), profile);
const { base, page } = qa;
try {
  mkdirSync(values.out, { recursive: true });
  for (const r of values.route) {
    for (const w of values.widths.split(",").map(Number)) {
      const h = HEIGHT[w] ?? 800;
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`${base}${r}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.locator("main.main").waitFor({ timeout: 60_000 });
      await page.waitForTimeout(1200);
      for (const sel of values.click) {
        await page.locator(sel).first().click();
        await page.waitForTimeout(300);
      }
      if (!values.viewport) {
        const full = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.setViewportSize({ width: w, height: Math.max(h, full) });
        await page.waitForTimeout(200);
      }
      const name = (r.replace(/[^\w-]+/gu, "-").replace(/^-|-$/gu, "") || "root") + `-${String(w)}.png`;
      const out = join(values.out, name);
      await page.screenshot({ path: out });
      process.stdout.write(`${out}\n`);
    }
  }
} finally {
  await qa.close();
}
