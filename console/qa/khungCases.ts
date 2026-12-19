// Các ca của trang khung dùng chung (Task 716): máy dò vỡ (qa/do-vo.ts) và công cụ chụp ảnh duyệt
// (qa/khung1812-shot.ts) dùng chung một danh sách, để ảnh chủ shop xem và trang máy dò soát là một.
import type { Page } from "@playwright/test";

/** Mỗi ca: tên → tham số trang, và bước thao tác trước khi soát (mở hộp hỏi khi chưa lưu…). */
export interface Case {
  q: string;
  steps?: (p: Page) => Promise<void>;
}

export const CASES: Record<string, Case> = {
  "don-bang": { q: "man=don" },
  "don-mo": { q: "man=don&mo=o2" },
  "don-mo-tai": { q: "man=don&mo=o2&ct=tai" },
  "don-mo-loi": { q: "man=don&mo=o2&ct=loi" },
  "don-mo-khong-thay": { q: "man=don&mo=khong-co" },
  "don-them": { q: "man=don&mo=moi" },
  "don-rong": { q: "man=don&tt=rong" },
  "don-mot": { q: "man=don&tt=mot" },
  "don-loi": { q: "man=don&tt=loi" },
  "don-403": { q: "man=don&tt=403" },
  "don-tai": { q: "man=don&tt=tai" },
  "don-thieu-quyen": { q: "man=don&quyen=thieu" },
  "don-hoi-luu": {
    q: "man=don&mo=o2",
    steps: async (p) => {
      await p.locator("#ghi-chu").fill("Khách đổi giờ giao");
      await p.getByRole("button", { name: /Dòng sau/u }).click();
      await p.getByRole("alertdialog").waitFor();
    },
  },
  // Task 719 V2, ảnh mẫu Đơn hàng phần 1 (danh sách + chi tiết, src/khung1812/DonMau.tsx): mọi trạng thái.
  "don719-bang": { q: "man=don719" },
  "don719-chon": { q: "man=don719&chon=1" },
  "don719-loc": { q: "man=don719&loc=1" },
  "don719-loc-mo": {
    q: "man=don719&loc=1",
    steps: async (p) => {
      await p.getByRole("button", { name: /Thêm lọc/u }).click();
      await p.getByRole("dialog").waitFor();
    },
  },
  "don719-chi-xem": { q: "man=don719&nhom=ship" },
  "don719-sau": { q: "man=don719&nhom=ship&tt=sau" },
  "don719-mot": { q: "man=don719&tt=mot" },
  "don719-rong": { q: "man=don719&tt=rong" },
  "don719-tai": { q: "man=don719&tt=tai" },
  "don719-loi": { q: "man=don719&tt=loi" },
  "don719-403": { q: "man=don719&tt=403" },
  "don719-thieu-quyen": { q: "man=don719&quyen=thieu" },
  "don719-mo": { q: "man=don719&mo=d1" },
  "don719-mo-duyet": { q: "man=don719&mo=d2" },
  "don719-mo-thieu-dia-chi": { q: "man=don719&mo=d4" },
  "don719-mo-thieu-quyen": { q: "man=don719&mo=d1&quyen=thieu" },
  "don719-mo-tai": { q: "man=don719&mo=d1&ct=tai" },
  "don719-mo-loi": { q: "man=don719&mo=d1&ct=loi" },
  "don719-dang-luu": { q: "man=don719&mo=d1&luu=dang" },
  "don719-luu-loi": { q: "man=don719&mo=d1&luu=loi" },
  "don719-phong-to": {
    q: "man=don719&mo=d1",
    steps: async (p) => {
      // Điện thoại không có nút phóng to (chi tiết đã đầy màn hình).
      const btn = p.getByRole("button", { name: "Phóng to" });
      if (!(await btn.isVisible())) return;
      await btn.click();
      await p.getByRole("button", { name: "Thu nhỏ" }).waitFor();
    },
  },
  "don719-hoi-luu": {
    q: "man=don719&mo=d1",
    steps: async (p) => {
      await p.getByLabel("Thêm ghi chú").fill("Khách đổi giờ giao");
      await p.getByRole("button", { name: /Dòng sau/u }).click();
      await p.getByRole("alertdialog").waitFor();
    },
  },
  // Lô 2: form thêm/sửa, hộp thoại (FormsDemo), kết quả từng phần và hủy đơn có lý do (OrdersDemo).
  "don-ketqua": { q: "man=don&hop=ketqua" },
  "don-huy": { q: "man=don&mo=o2&hop=huy" },
  "form-bang": { q: "man=form" },
  "form-sua": { q: "man=form&mo=SP-2401&tt=sua" },
  "form-loi": { q: "man=form&mo=SP-2401&tt=loi" },
  "form-luu": { q: "man=form&mo=SP-2401&tt=luu" },
  "form-ghi-chu": {
    q: "man=form&mo=SP-2401&hop=ghi-chu",
    steps: async (p) => {
      // Hỏi mở sẵn cạnh nút xóa ghi chú đầu: cuộn nút vào giữa khung để thấy cả nút lẫn câu hỏi.
      await p.getByRole("button", { name: "Xóa ghi chú" }).first().scrollIntoViewIfNeeded();
      await p.getByRole("alertdialog", { name: "Xóa ghi chú này?" }).waitFor();
    },
  },
  "form-xoa": { q: "man=form&mo=SP-2401&hop=xoa" },
  "form-ncc": { q: "man=form&hop=ncc" },
  "form-ncc-loi": { q: "man=form&hop=ncc-loi" },
  "form-gia": { q: "man=form&hop=gia" },
  manh: { q: "man=manh" },
  kho: { q: "man=kho" },
  "kho-cuon": {
    q: "man=kho",
    steps: async (p) => {
      // Cuộn bảng sang phải: cột ghim phải vẫn đứng yên, cột ghim trái che phần cuộn qua.
      // Dưới 1024px bảng thành thẻ: không có bảng để cuộn, bỏ qua.
      await p.evaluate(() => {
        const box = document.querySelector("[data-slot=data-table] > div");
        if (box !== null) box.scrollLeft = 400;
      });
    },
  },
  lendon: { q: "man=lendon" },
  "lendon-rong": { q: "man=lendon&tt=rong" },
  "lendon-loi": { q: "man=lendon&tt=loi" },
  "lendon-luu": { q: "man=lendon&tt=luu" },
  tong: { q: "man=tong" },
  "tong-rong": { q: "man=tong&tt=rong" },
  "tong-loi": { q: "man=tong&tt=loi" },
  "tong-tai": { q: "man=tong&tt=tai" },
};

/** Mở một ca trên Vite dev, chặn mọi yêu cầu ra ngoài, chờ phông chữ và hết chuyển động. */
export async function openCase(page: Page, base: string, c: Case) {
  await page.route("**/*", (r) => (r.request().url().startsWith(base) ? r.fallback() : r.abort("blockedbyclient")));
  await page.goto(`${base}/khung-1812.html?${c.q}`, { waitUntil: "networkidle", timeout: 120_000 });
  await page.locator("main").waitFor({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await c.steps?.(page);
  await page.waitForTimeout(500);
}
