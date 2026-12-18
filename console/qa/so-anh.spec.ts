// So ảnh từng ca của trang khung với ảnh chuẩn chủ shop đã OK (cấu hình và cách cập nhật: qa/so-anh.config.ts).
import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { CASES, openCase } from "./khungCases.ts";

const SIZES = [
  { width: 1512, height: 767 },
  { width: 390, height: 844 },
];

for (const [name, c] of Object.entries(CASES)) {
  for (const size of SIZES) {
    const shot = `${name}-${String(size.width)}.png`;
    test(`${name} ở ${String(size.width)}`, async ({ browser, baseURL }, info) => {
      const updating = info.config.updateSnapshots !== "none";
      test.skip(
        !updating && !existsSync(info.snapshotPath(shot, { kind: "screenshot" })),
        "chưa có ảnh chuẩn chủ shop OK",
      );
      const phone = size.width < 768;
      const context = await browser.newContext({
        viewport: size,
        reducedMotion: "reduce",
        ...(phone ? { hasTouch: true, isMobile: true } : {}),
      });
      const page = await context.newPage();
      await openCase(page, baseURL ?? "", c);
      await expect(page).toHaveScreenshot(shot);
      await context.close();
    });
  }
}
