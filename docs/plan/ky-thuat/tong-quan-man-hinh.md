# Tổng quan, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit. Nội dung màn nằm ở `docs/plan/tong-quan.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào báo điều phối đánh ✅ ở `tien-do-cac-module-con-lai.md` ngay việc đó.

**Mục tiêu:** màn Tổng quan chạy bằng dữ liệu giả, khớp việc 1 đến 4 của plan module; chủ shop chốt rồi mới nối API.

**Cách làm:** mỗi khối là một component tự gọi dữ liệu, tự báo lỗi, tự ẩn theo quyền. Màn thay `DangLamLai` ở `/bao-cao/tong-quan`. **Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, recharts qua `components/ui/chart.tsx`, vitest. **Spec:** `docs/plan/tong-quan.md`, `DESIGN.md`. **Làn:** A.

**Đổi so với plan module (đối số trên Nhanh 25/12):** Lợi nhuận ở Tổng quan của Nhanh không khớp báo cáo Doanh thu cùng kỳ. Bản đầu vì vậy khóa cột **Lợi nhuận** và **%DT**. **Chủ shop 25/12: phải hiện.** Màn đã hiện cả hai bằng dữ liệu giả, kèm "n dòng chưa có giá vốn"; máy chủ trả ở TQ-4 (`tong-quan-may-chu.md`).

## Chỗ dễ sai, người soát xem kỹ

1. Hai kiểu đếm ngày trên cùng một màn: bảng Kênh bán "7 ngày" là 7 ngày lịch tính cả hôm nay; khối Đơn hàng "7 ngày" là hôm nay cộng 7 ngày trước. Có test (việc 1, việc 3).
2. Kỳ trước bằng 0: % so kỳ trước là "—", không phải +100% hay Infinity. Có test (việc 1).
3. Một khối lỗi làm trắng cả trang. Kiểm tay từng khối (việc 4).
4. Người thiếu quyền vẫn gửi request của khối đã ẩn. Có test (việc 1).
5. Bấm số ra danh sách có số đơn khác con số vừa bấm. Kiểm tay cả 4 cột (việc 4).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `screens/reports/period.ts`: `presetPeriod`, `addDays`, `daysBetween`, `previousRange`, `vnToday` | Mọi ô chọn kỳ. Thêm lựa chọn mới vào đây, không viết hàm ngày thứ hai |
| `screens/reports/reportAccess.ts`: `useReportAccess` | Ẩn khối theo quyền |
| `screens/reports/format.ts`: `money`, `count`, `rate`, `dayLabel` | Mọi con số |
| `shared/khung`: `Section`, `ErrorBlock`, `EmptyBlock`, `LoadingLines`, `useColumns`, `ColumnMenu`, `LockedItem`, `Thumb`, `StatusBadge` | Khung khối, nút Cột, cột khóa |
| Chi tiết đơn, danh sách đơn của `screens/don/` | Mở đơn tại chỗ, link lọc sẵn |

## Kiểu và hàm thêm vào `pendingApi.ts`

```ts
export interface Trio { revenue: number; orders: number; items: number }
export interface ChannelRow { channel: "facebook" | "web" | "manual" | "unknown"; now: Trio; previous: Trio }
export interface SalesOverview { from: string; to: string; total: { now: Trio; previous: Trio }; channels: ChannelRow[];
  days: { date: string; channel: ChannelRow["channel"]; revenue: number; orders: number }[] }
export type StatusGroup = "new" | "packing" | "shipping" | "cancelled_returned";
export interface TopSeller { productId: string; variantId: string; sku: string; name: string; color: string; size: string;
  sold: number; returned: number; revenue: number }
export interface StockTotals { quantity: number; saleValue: number; costValue?: number; missingCost: number }
export function getSalesOverview(q: { from: string; to: string; warehouseIds: string[] }): Promise<SalesOverview>;
export function getStatusGroupCounts(q: { from: string; to: string }): Promise<Record<StatusGroup, number>>;
export function getTopSellers(q: { from: string; to: string; limit: 10 | 30 | 50 }): Promise<TopSeller[]>;
export function getStockTotals(): Promise<StockTotals>;
```

Kênh hiện chữ: `manual` → Admin, `facebook` → Facebook, `web` → Website (chủ shop 25/12). `unknown` chỉ hiện khi có số.

## Các việc

### Việc 1. Khung trang, bảng Kênh bán

**Tệp:** tạo trong `console/src/screens/reports/overview/`: `Overview.tsx`, `ChannelTable.tsx`, `overviewRules.ts`, `overviewRules.test.ts`, `pendingApi.ts`; tạo `console/qa/fakeBaoCao.ts`; sửa `screens/reports/route.tsx`, `period.ts`, `period.test.ts`, `console/qa/devGia.ts`.

- [ ] **Bước 1: test đỏ trước.**
  - `presetPeriod` thêm `week`, `last_week`, `last_month`. Hôm nay thứ Sáu 25/12/2026: tuần này 21–25/12, tuần trước 14–20/12, tháng trước 01–30/11, 7 ngày 19–25/12.
  - `changePct(now: number, prev: number): number | null`: (150, 100) → 50; (0, 100) → −100; (5, 0) → `null`; (0, 0) → `null`.
  - `share(part: number, total: number): number | null`: tổng 0 → `null`.
  - `averageOrder(revenue: number, orders: number): number | null`: 0 đơn → `null`.
  - `visibleBlocks(can: (p: string) => boolean): BlockKey[]`: chỉ `order.read` → `["orders", "latest"]`; chỉ `report.sales.read` → `["channels", "chart", "top"]`; không quyền nào → `[]`. Khối không có trong danh sách thì không render, nên không gửi request.
- [ ] **Bước 2: dữ liệu giả** `fakeBaoCao.ts`: 120 ngày, 3 kênh; một ngày cao gấp 10; một tuần không có đơn; biến thiếu từng quyền; biến lỗi từng khối.
- [ ] **Bước 3:** dựng bảng: ô Cửa hàng, 9 kỳ, nút Cột (SL SP trung bình tắt sẵn), Ads, Lợi nhuận, %DT khóa; dòng chú thích cách tính. 375: mỗi kênh một thẻ. Kiểm, commit, báo điều phối đánh ✅.

### Việc 2. Biểu đồ doanh thu

**Tệp:** tạo `RevenueChart.tsx`; sửa `overviewRules.ts` và test.

- [ ] **Bước 1: test đỏ trước.** `fillDays(rows, from, to)`: ngày không có đơn ra 0 đủ mọi kênh; 14 ngày luôn ra 14 cột.
- [ ] **Bước 2:** 4 cách xem, 5 kỳ (mặc định 14 ngày); rê chuột hiện số, bấm một ngày giữ số đó kèm link danh sách đơn của ngày. Màu lấy từ biến màu biểu đồ sẵn có, kiểm cả nền tối nếu màn đang có. Kiểm, commit, báo điều phối đánh ✅.

### Việc 3. Khối Đơn hàng, Đơn mới, Bán chạy, Tồn kho

**Tệp:** tạo `OrderBlock.tsx`, `LatestOrders.tsx`, `TopSellers.tsx`, `StockBlock.tsx`; sửa `period.ts`, `overviewRules.ts` và test.

- [ ] **Bước 1: test đỏ trước.** `sincePeriod(n: 2 | 3 | 5 | 7, today: string): Period`: ngày 24/12, n = 2 → 22–24/12; n = 7 → 17–24/12.
- [ ] **Bước 2:** dựng bốn khối. "Trả hàng hoàn tiền" và Danh sách thông báo khóa; Số dư không hiện. Bán chạy: thiếu quyền giá không ảnh hưởng (không có cột giá vốn). Tồn kho: thiếu `catalog.cost.read` thì ẩn ô giá vốn. Màn hẹp: Kênh bán trên cùng, rồi Đơn hàng, Đơn mới (chủ shop 25/12).
- [ ] **Bước 3:** bấm số mở `/don` với `statusGroup`, `createdFrom`, `createdTo`, `orderType=ship`; `fakeDon.ts` hiểu ba bộ lọc này. Bấm đơn mở chi tiết tại chỗ. Kiểm, commit, báo điều phối đánh ✅.

### Việc 4. Tự kiểm trọn luồng

- [ ] Đi đủ việc 4 của plan module, thêm: từng khối lỗi riêng rồi Thử lại; thiếu từng quyền; 0 đơn; 999 đơn; tên dài. Ở 1512, 768, 375; chụp ảnh; ghi "Chưa kiểm gì"; gửi chủ shop chốt. Đánh ✅.

### Việc 5. Nối API thật (sau khi chủ shop chốt; TQ-1 đến TQ-3 và BC-3 đã gộp)

- [ ] **Bước 1:** thay `pendingApi.ts` bằng client sinh, xóa tệp.
- [ ] **Bước 2: đối số.** Cộng tay một ngày ít đơn: tổng bảng bằng tổng tiền hàng các đơn tạo ngày đó, kể cả đơn hủy. Bấm 4 ô khối Đơn hàng: số đơn trong danh sách bằng con số. Bán chạy khớp báo cáo Bán chạy cùng kỳ. Tồn kho khớp dòng Tổng của báo cáo Tồn kho.
- [ ] **Bước 3:** kiểm bằng tài khoản Bán hàng, Kho, Chủ shop. tsc, eslint, `npx vitest run src/screens/reports src/app qa`. Commit, pull request, CI xanh → báo điều phối đánh ✅.
