# Task 596 — Review bổ sung màn Báo cáo + Tiền COD (sau 574, 591)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không áp dụng (chỉ sửa console/src/screens/reports; không đổi Go).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi; chỉ dùng GET /reports/sales/dashboard (Task 576/587) như cũ.
- Chỗ dùng trên màn hình: `ui/DataTable.tsx` (bảng ảo: đo lại scrollMargin, đầu bảng dính từ 1000px; dùng ở reports/PagedReport), `ui/FileDrop.tsx` (thêm `extensions`; dùng ở ImportDialog COD, ảnh, banner), `cod/Paged.tsx` (4 danh sách dùng PagedTable), `reports/DrilldownPanel.tsx`, `dashboardData.ts`. `Dashboard.tsx` (Tổng quan /bao-cao/tong-quan): 7 ô số → 4 số chính; bảng Theo kênh → thanh tỷ lệ; `reports.css`. Bảng Theo ngày giữ nguyên.
- Câu sqlc, bảng, pha migration: không áp dụng.
- Test sẽ chạy: vitest console/src/screens/reports (Dashboard.test.tsx sửa), tsc, eslint.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `Delta`, `NumCell`, `.bar` đã có trong màn Báo cáo; ui/ không có thành phần thanh tỷ lệ.
- Dùng lại / viết mới vì: dùng lại Kpi, Delta, NumCell, CSS `.bar`; `ChannelShare` là hàm nhỏ trong Dashboard.tsx (chỉ một chỗ dùng, không đủ lý do đưa vào ui/).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng 5.x/6.x: thay đổi chỉ ở màn hình, không chạm database, tiền (chỉ hiển thị số máy chủ trả), quyền, hàng đợi. Tỷ lệ hoàn là phép chia hiển thị từ hai số máy chủ trả, không ghi đâu.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 4 số chính, tỷ lệ hoàn làm tròn xuống, không còn 4 ô cũ, link Báo cáo đơn giữ kỳ | Dashboard.test.tsx "Hôm nay: 8 đơn lên…", "không có đơn xong…" | `npx vitest run src/screens/cod src/screens/reports src/ui src/screens/payments src/screens/inventory src/screens/carriers` | 73 tệp, 732 test qua |
| Thanh kênh 68/19/13%, kênh 0 đơn không có nút, doanh số 0 thanh rỗng, drilldown theo kênh `placed_active` | Dashboard.test.tsx "Theo kênh: thanh tỷ lệ…", "kênh lạ…", "bấm số của kênh Facebook…" | như trên | qua |
| Lỗi tải trang sau của danh sách COD giữ bảng, báo lỗi, Thử lại | StatementsPage.test.tsx "còn nextCursor…" | như trên | qua |
| Trang sau của drilldown bận có câu giải thích | DrilldownPanel.test.tsx "trang sau bận…" | như trên | qua |
| FileDrop nhận .csv khi loại trống, từ chối đuôi lạ | FileDrop.test.tsx "extensions…"; ImportDialog.test.tsx (CSV type "") | như trên | qua |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint src/screens/cod src/screens/reports src/ui`; `npx prettier --check src` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Task 596 không có trong tệp PLAN (review bổ sung theo LUẬT REVIEW MÀN 29/11).

### Phát hiện của reviewer đã sửa

- reports: link Báo cáo đơn giữ kỳ; tỷ lệ hoàn làm tròn xuống (cùng Q-X2); CSS 4 cột, không cỡ chữ mới; ChannelShare đặt ngay sau biểu đồ giờ; drilldown trang sau bận có câu; `isDashboard` kiểm `byHour`, `previous`.
- ui/DataTable: scrollMargin đo lại khi bố cục đổi (ResizeObserver); đầu bảng ảo dính theo cửa sổ từ 1000px, top 56px dưới thanh .top (dưới 1000px giữ cuộn ngang; reviewer lượt 1-2: bảng rộng bị cắt, thanh .top che đầu bảng).
- cod: PagedTable báo lỗi tải trang sau; ImportDialog dùng `FileDrop` của ui/ (thêm `extensions`), bỏ ô kéo thả tự dựng và CSS `.cod-drop`.

### Test e2e viết sẵn, chưa chạy

(không có; chủ shop 28/11: không Playwright)

## Việc phát hiện thêm

- TopSellers: cột size chỉ ghép được với 200 mẫu đầu của `listProducts` (bỏ nextCursor); nên cho API bán chạy trả sẵn size còn bán. Chưa làm (cần đổi API 587).
- Tỷ lệ hoàn 30 ngày đúng mockup cần API riêng (QĐ-596-a).
- Bố cục `.split` của mockup (Việc cần làm ngay ở cột phải 300px): giữ xếp dọc vì khối này hiện cả cho người không có quyền doanh số (HV13) và nằm trên bộ chọn kỳ; QĐ-596-d. Chờ chủ shop nhìn thật nếu muốn đổi.
- Còn tự dựng trạng thái tải/lỗi/rỗng (`div.box`), tablist, `<select>` thô trong reports: ReportBanners, RunNotice, StockReport, MovementsReport, InventoryFilters, ProductsExportButton; `MoreBar` của ma-giam-gia dùng `btn` cũ. Chuyển sang ui/ ở task riêng (tệp đang trong eslint-legacy-ui.json hoặc lint không bắt).
- COD thiếu test: lỗi trang đầu Chi tiết, 403 khi chốt, bấm đúp Chốt/Nhập, parse_failed, nhóm Chưa khớp, biên đúng 30 ngày; OverduePage ghi cứng "quá 14 ngày" trong khi ngưỡng là cài đặt (CODOverdueDays).
- RunsPage: `viewPath` chỉ mang from/to (mất nhóm và cơ sở của lần chạy Báo cáo đơn); Tổng quan tự tải lại 60 s nhưng ngăn chi tiết đang mở không tải lại theo.
- StatementDetailPage: lỗi trang kế khi đã có dữ liệu cũng bị nuốt (cùng kiểu Paged).

## Reviewer

Kết luận: ĐẠT (3 lượt, reviewer chỉ đọc).
- Lượt 1 nhóm reports: ĐẠT. Đã đọc hết Dashboard.tsx, DrilldownPanel.tsx, dashboardData.ts, HourChart.tsx; diff reports.css, reportsTestkit.tsx, các test; mockup man-chinh.html 262-311. Đã sửa ghi chú isDashboard (kiểm thêm previous.active/byHour/avgGoodsAmount).
- Lượt 1 nhóm cod + ui: CẦN SỬA. Đã đọc hết ImportDialog.tsx, Paged.tsx, FileDrop.tsx, DataTable.tsx; ui.css, styles.css, PagedReport.tsx, diff test/cod.css/codRules/codTestkit. Lỗi: bảng ảo bị cắt từ 760px, đầu bảng dính nằm dưới .top. Đã sửa: ui.css chỉ từ 1000px, overflow visible, th top 56px.
- Lượt 2: CẦN SỬA (.top luôn hiện) → sửa top 56px. Lượt 3: ĐẠT.
- CI: ci-task từ xa (run 46283245549, github): cổng tĩnh xanh, không có gói Go nào. Console: tsc, eslint, prettier sạch; vitest cod+reports+ui 44 tệp 431 test qua (sau sửa cuối).

## Quyết định thay chủ shop

- **QĐ-596-a (số thứ tư của 4 số chính):** mockup ghi "Tỷ lệ hoàn 30 ngày" nhưng API 576/587 không trả tỷ lệ 30 ngày. Chọn "Tỷ lệ hoàn" trong kỳ = hoàn ÷ (thành công + hoàn), cùng ngày hoàn tất, "—" khi chưa có đơn xong; bấm mở danh sách đơn hoàn. Vì sao: đúng ý mockup, không thêm API, dễ đảo. Khác: thêm API 30 ngày (ngoài phạm vi, cần task riêng) — ghi vào Việc phát hiện thêm. Không có dòng so kỳ trước cho ô này (mockup dùng "điểm", Delta hiện tính %).
- **QĐ-596-b (thanh kênh):** thanh chia đoạn theo tỷ lệ doanh số đơn chưa hủy (mockup 68/19/13 khớp doanh số); dòng chữ mỗi kênh "N đơn · tiền", bấm số mở danh sách `placed_active` của kênh (giữ drilldown theo kênh cũ). Bỏ cột Phí ship thu khách và Đơn lên theo kênh (mockup thay bảng 4 dòng); số đó còn ở Báo cáo đơn.
- **QĐ-596-d:** giữ bố cục xếp dọc (xem Việc phát hiện thêm); dòng nói rõ vì sao: HV13 và vị trí trên bộ chọn kỳ. Phương án khác: chia 2 cột như mockup, chỉ khi người xem có quyền doanh số.
- **QĐ-596-c:** 4 ô Đơn hủy/Thành công/Hoàn/Hàng khách trả bỏ khỏi Tổng quan theo mockup; thêm dòng dẫn tới Báo cáo đơn.
