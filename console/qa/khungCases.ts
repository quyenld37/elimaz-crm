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
