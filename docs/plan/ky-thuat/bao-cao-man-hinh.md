# Báo cáo, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit. Nội dung màn nằm ở `docs/plan/bao-cao.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào báo điều phối đánh ✅ ở `tien-do-cac-module-con-lai.md` ngay việc đó.

**Mục tiêu:** trang danh sách và 5 báo cáo (Doanh thu, Trạng thái, Kênh bán và nguồn, Bán chạy, Tồn kho) chạy bằng dữ liệu giả, khớp việc 1 đến 6 của plan module.

**Cách làm:** một khung chung (bộ lọc, dòng đứng yên, nút Cột, trạng thái chờ) rồi mỗi báo cáo chỉ khai cột và nguồn số. Màn chỉ hiện số máy chủ trả; phép cộng, chia nằm ở `reportRules.ts` có test. **Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, recharts, vitest. **Spec:** `docs/plan/bao-cao.md`, `DESIGN.md`. **Làn:** A.

## Chỗ dễ sai, người soát xem kỹ

1. Cộng dòng Tổng từ các dòng đang hiện thay vì cả kỳ: sang trang 2 là sai. Tổng lấy từ máy chủ. Kiểm tay (việc 5).
2. Tiền cột Tổng của báo cáo Trạng thái phải trừ Hủy và Chuyển hoàn, còn số đơn thì không trừ. Có test (việc 3).
3. Chia cho 0 ở %, Trung bình, CVR ra "—". Có test (việc 1).
4. Thiếu quyền giá vốn mà vẫn suy ra được từ cột Lợi nhuận: ẩn cả hai cột. Có test (việc 1).
5. Bấm một ô ra danh sách khác số trong ô. Kiểm tay từng báo cáo (việc 6).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `period.ts`, `useReportPeriod.ts` | Khoảng ngày, giữ nguyên khi sang báo cáo khác (nằm trên URL) |
| `useReport.ts`, `useRunNotice.ts`, `runsData.ts` | Kỳ dài chạy nền: "Đang tính, sẽ báo khi xong" |
| `reportAccess.ts`, `format.ts`, `cells.ts`, `useMorePages.ts`, `inventoryData.ts` | Quyền, chữ số, ô bấm được, trang sau, danh sách kho |
| `shared/khung`: `useColumns`, `ColumnMenu`, `LockedItem`, `Pager`, `Suggest`, `Thumb`, `PageHeader` | Nút Cột, cột khóa, tìm sản phẩm |
| `overview/pendingApi.ts`: `StockTotals`, `StatusGroup` | Tồn kho |

## Kiểu và hàm thêm vào `pendingApi.ts`

```ts
export interface RevenueRow { key: string; placed: number; delivered: number; returnFee: number; discount: number;
  revenue: number; cost?: number; profit?: number; missingCost?: number } // key: "2026-12-25" hoặc "2026-12"
export interface RevenueReport { rows: RevenueRow[]; total: RevenueRow }
export type StatusTab = "time" | "warehouse" | "staff" | "channel";
export type DateBasis = "created" | "handed_over" | "delivered";
export interface Cell { orders: number; amount: number }
export type StatusCol = "new" | "awaiting" | "confirmed" | "out_of_stock" | "transfer" | "packing" | "packed" | "awaiting_pickup"
  | "shipping" | "delivered" | "failed" | "cancel_customer" | "cancel_system" | "cancel_carrier" | "returning" | "return_confirm" | "returned";
export interface StatusRow { key: string; label: string; cells: Record<StatusCol, Cell> }
export interface SourceRow { channel: string; sourceId?: string; label: string; created: Cell; lost: Cell; net: Cell; delivered: Cell }
export interface SellerRow { key: string; name: string; sku?: string; thumbnail?: string; onHand?: number; sold: number; returned: number;
  soldAmount: number; returnedAmount: number; discount: number; revenue: number; profit?: number; missingCost?: number }
export interface StockRow { variantId: string; sku: string; name: string; onHand: number; held: number; inTransit: number;
  available: number; costValue?: number; saleValue: number }
```

"Doanh số" = `delivered` (đã trừ đơn trả, chưa trừ chiết khấu), không phải trường riêng. "Đổi kho hàng" và "Xác nhận hoàn" chưa có ở CRM: cột vẫn hiện, số 0.

## Các việc

### Việc 1. Trang danh sách và khung chung

**Tệp:** tạo trong `console/src/screens/reports/`: `ReportIndex.tsx`, `catalog.ts`, `ReportFrame.tsx`, `ReportTable.tsx`, `reportRules.ts`, `reportRules.test.ts`, `pendingApi.ts`; sửa `route.tsx`, `route.test.tsx`, `console/src/app/menu.ts`, `console/qa/fakeBaoCao.ts`.

- [ ] **Bước 1: test đỏ trước.**
  - `ratio(a: number, b: number): number | null`: b = 0 → `null`. `averagePerDay(total: number, days: number): number`: làm tròn 0,5 lên.
  - `visibleColumns(cols, can)`: thiếu `catalog.cost.read` → không có `cost`, `profit`, `costValue`.
  - `visibleReports(can)`: thiếu `report.inventory.read` → không có Tồn kho; báo cáo khóa vẫn hiện, có ổ khóa.
- [ ] **Bước 2:** danh sách 7 nhóm, đúng tên và thứ tự của `bao-cao.md`; khung có bộ lọc ngày, kho, nút Cột, Xuất dữ liệu và In báo cáo khóa, dòng Tổng đứng yên khi cuộn. Bỏ ngày → 7 ngày gần nhất.
- [ ] **Bước 3:** đường mới `/bao-cao/doanh-thu`, `/bao-cao/trang-thai`, `/bao-cao/kenh-ban`, giữ `/bao-cao/ban-chay`, `/bao-cao/ton-kho`. Đường cũ `/bao-cao/don` về `/bao-cao/trang-thai`; `van-chuyen`, `chiet-khau`, `tep-xuat` về `/bao-cao`. Kiểm 1 ngày, 1 năm, 0 số, 375. Commit, báo điều phối đánh ✅.

### Việc 2. Doanh thu theo thời gian

**Tệp:** tạo `revenue/RevenueReport.tsx`, `revenue/revenueColumns.ts`; sửa `reportRules.ts` và test.

- [ ] **Bước 1: test đỏ trước.** `revenueColumns`: đủ 19 cột đúng thứ tự; mặc định 6 cột của plan; Doanh thu, Giá vốn, Lợi nhuận `hideable: false`. `shareOfTotal`: Đơn thành công 100%, cột khác chia cho Đơn thành công.
- [ ] **Bước 2:** biểu đồ, ba dòng đầu Tổng, Trung bình, Tỷ lệ / Tổng, chú thích cách tính. Có dòng thiếu giá vốn thì ghi "n dòng chưa có giá vốn" cạnh Lợi nhuận. Bấm ngày mở danh sách đơn giao xong ngày đó. Kiểm theo ngày, theo tháng. Commit, báo điều phối đánh ✅.

### Việc 3. Trạng thái; Kênh bán và nguồn

**Tệp:** tạo `status/StatusReport.tsx`, `status/statusRules.ts` và test, `source/SourceReport.tsx`, `source/sourceColumns.ts`.

- [ ] **Bước 1: test đỏ trước.** `compact(cells): Record<"confirm"|"pack"|"ship"|"failed"|"done"|"cancel"|"return", Cell>` đúng bảng gộp của plan, `out_of_stock` nằm ở `cancel`. `rowTotal(cells): Cell`: 7 cột mỗi cột 1 đơn 100.000đ → 7 đơn, 500.000đ. `cvr`: thành công ÷ đơn tạo, 0 đơn → `null`.
- [ ] **Bước 2:** 4 tab, 3 cách lọc ngày, rút gọn 8 cột, chi tiết 17 cột cuộn ngang với cột đầu đứng yên; khối Lưu ý đóng được, nhớ trên máy; mục Chú ý cuối trang. Kênh bán: 4 nhóm cột, mở kênh ra nguồn.
- [ ] **Bước 3:** kiểm 1 dòng, 31 dòng, tên nhân viên dài, 375. Commit, báo điều phối đánh ✅.

### Việc 4. Bán chạy

**Tệp:** tạo `sellers/SellersReport.tsx`, `sellers/sellerColumns.ts`.

- [ ] Dựng bảng: Sản phẩm cha, lọc danh mục và sản phẩm, sắp xếp 4 cột (sắp ở máy chủ), chú thích công thức. Thiếu `report.inventory.read` thì ẩn cột Tồn. Không có nút "Đơn lên, chưa hủy", không có cột Số đơn. Kiểm tên dài, bán nhiều nhưng hết hàng, trả nhiều hơn bán (số âm). Commit, báo điều phối đánh ✅.

### Việc 5. Tồn kho theo sản phẩm

**Tệp:** tạo `stock/StockReport.tsx`, `stock/stockColumns.ts`.

- [ ] Dựng bảng 100 dòng một trang, dòng Tổng, nút "Hiển thị tổng tất cả các trang", tồn âm chữ đỏ, không ô chọn ngày. Bấm sản phẩm mở chi tiết, tab Tồn kho. Kiểm 3.000 dòng, thiếu quyền giá. Commit, báo điều phối đánh ✅.

### Việc 6. Tự kiểm trọn luồng

- [ ] Mỗi báo cáo: 1 ngày, 30 ngày, không số; cộng tay một bảng nhỏ so với dòng Tổng; bấm một ô ra đúng số đơn; kỳ dài chạy nền; thiếu từng quyền. Ở 1512, 768, 375; chụp ảnh; ghi "Chưa kiểm gì"; gửi chủ shop chốt. Đánh ✅.

### Việc 7. Nối API thật (sau khi chủ shop chốt; TQ-3, BC-1 đến BC-5 đã gộp)

- [ ] **Bước 1:** thay `pendingApi.ts` bằng client sinh, xóa tệp.
- [ ] **Bước 2: đối số.** Lấy 10 đơn nhập tay trên máy dev, tính tay đủ cột Doanh thu, Bán chạy, Trạng thái, so từng ô. So một tháng với Nhanh chỉ làm được khi CRM có đơn thật: ghi vào "Chưa kiểm gì", không báo là đã khớp Nhanh.
- [ ] **Bước 3:** kiểm bằng tài khoản Bán hàng, Kho, Kế toán, Chủ shop. tsc, eslint, `npx vitest run src/screens/reports src/app qa`. Commit, pull request, CI xanh → báo điều phối đánh ✅.
