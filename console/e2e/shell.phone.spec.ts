// Menu trượt trên điện thoại (WebKit, đuôi .phone.spec.ts; kế hoạch M1 Task 48): ☰ mở menu từ trái, nút chạm cao
// 44 px, Escape và nền mờ đóng menu. Thao tác bằng chạm (tap) như trên điện thoại thật: WebKit giả lập điện thoại
// (hasTouch) không nhận click chuột của Playwright vào nút trong thanh trên dính (sticky).
import { expect, PHONE, SIDE, test } from "./fixtures";

test.use({ viewport: PHONE, hasTouch: true });

test("☰ mở menu; nền mờ đóng; nút chạm 44 px", async ({ page, api }) => {
  await api.live();
  await api.catalog();
  await page.goto("/");
  const open = page.getByRole("button", { name: "Mở menu" });
  const box = await open.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThanOrEqual(44);
  await open.tap();
  // Menu trượt: chữ ELIMAZ, mục Sản phẩm (bản B gom Danh sách sản phẩm vào đó), ô người dùng.
  const nav = page.locator(SIDE);
  await expect(nav).toBeVisible();
  await expect(nav.getByTitle("lan@elimaz.vn")).toBeVisible();
  await expect(nav.getByRole("link", { name: /^Sản phẩm/ })).toBeVisible();
  // Sidebar shadcn trên điện thoại rộng 18rem, chừa nền mờ bên phải để chạm đóng.
  const navWidth = (await nav.boundingBox())?.width ?? 0;
  expect(navWidth).toBeGreaterThan(280);
  expect(navWidth).toBeLessThan(PHONE.width - 60);
  // Sheet mở là hộp modal: Radix ẩn phần còn lại khỏi cây trợ năng, nên đọc nút ☰ theo thuộc tính.
  await expect(page.locator('button[aria-label="Mở menu"]')).toHaveAttribute("aria-expanded", "true");
  await page.touchscreen.tap(370, 400);
  await expect(nav).toBeHidden();
  await open.tap();
  await expect(nav).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(nav).toBeHidden();
  await expect(open).toBeFocused();
});
