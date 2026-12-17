// Khung màn hình trên trình duyệt thật (kế hoạch M1 Task 48): tải ở 1512 × 767 và 390 × 844; API tắt → băng báo của
// M0 hiện và khung vẫn đứng. Chạy trên Chromium (mọi spec); API giả qua fixtures (xem e2e/fixtures.ts).
import type { Page } from "@playwright/test";
import { TEXT_EMPTY_HOME } from "../src/app/router";
import { TEXT_API_DOWN } from "../src/shell/Banner";
import { expect, forEachViewport, SIDE, test } from "./fixtures";

/** Chữ ELIMAZ: ở khung rộng nằm sẵn ở đầu cột trái; ở điện thoại thanh trên không vẽ chữ này (bản B), chữ nằm đầu menu trượt. */
async function expectWordmark(page: Page, wide: boolean) {
  if (wide) {
    await expect(page.locator(".wordmark:visible")).toBeVisible();
    return;
  }
  await page.getByRole("button", { name: "Mở menu" }).click();
  await expect(page.locator(`${SIDE} .wordmark`)).toBeVisible();
  // Bấm nền mờ bên phải menu trượt (Sheet của Sidebar shadcn) để đóng.
  await page.mouse.click(370, 400);
  await expect(page.locator(SIDE)).toBeHidden();
}

forEachViewport((vp) => {
  test("khung tải: chữ ELIMAZ, không băng báo khi API sống, không tràn ngang", async ({ page, api }) => {
    await api.live();
    await api.catalog();
    await page.goto("/");
    if (vp.width >= 1000) await expectWordmark(page, true);
    await expect(page.getByText(TEXT_API_DOWN)).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    if (vp.width >= 1000) {
      // Cột trái 240 px; trang đầu là Danh sách sản phẩm (mục Sản phẩm là mục đầu của menu, bản B gom Danh sách sản phẩm vào đó); ô người dùng ở cuối cột.
      const side = page.locator(SIDE);
      await expect(side).toBeVisible();
      // 240 px gồm cả viền phải 1 px của khung Sidebar.
      expect((await page.locator('[data-slot="sidebar-container"]').boundingBox())?.width).toBeCloseTo(240, 0);
      await expect(side.getByTitle("lan@elimaz.vn")).toBeVisible();
      await expect(side.getByRole("link", { name: /^Sản phẩm/ })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("button", { name: "Mở menu" })).toBeHidden();
    } else {
      const top = page.getByRole("banner");
      await expect(top).toBeVisible();
      expect((await top.boundingBox())?.height).toBeCloseTo(56, 0);
      // Nội dung bắt đầu ngay dưới thanh trên (không bị đẩy xuống giữa màn khi trang ngắn).
      expect((await page.getByRole("main").boundingBox())?.y).toBeCloseTo(56, 0);
      await expect(page.locator(SIDE)).toBeHidden();
      await expectWordmark(page, false);
    }
  });

  test("API tắt → băng Hệ thống tạm ngừng hiện, khung vẫn đứng", async ({ page, api }) => {
    await api.down();
    await page.goto("/");
    await expect(page.getByText(TEXT_API_DOWN)).toBeVisible();
    await expectWordmark(page, vp.width >= 1000);
    await expect(page.getByText(TEXT_EMPTY_HOME)).toHaveCount(0);
  });
});
