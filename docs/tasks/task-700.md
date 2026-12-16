# Task 700 — Tổng quan theo mockup ux-1612: việc cần làm, mục tiêu ngày, khách đáng chú ý

Kế hoạch: `docs/giao-viec/2026-12-16-phien-2-tong-quan-bao-cao.md` việc 1; yêu cầu `docs/yeu-cau/2026-12-16-tong-quan-bao-cao-khuyen-mai.md` (ca 1–7b); mockup `docs/mockups/ux-1612/src/tong-quan.html` (chủ shop chốt 16/12/2026, các dòng đổi hành vi đã OK). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `order.Settings` thêm trường `DailyRevenueTarget`, `order.SettingsPatch` thêm `DailyRevenueTarget *int64` (chỉ thêm, không đổi chữ ký); mới `order.FieldDailyRevenueTarget`, `order.MaxDailyRevenueTarget`. Chỗ dùng ngoài gói: `internal/httpapi/handlers_order_settings.go`, `handlers_web_requests.go` (chỉ đọc `ExchangeWindowDays`, không ảnh hưởng). `Settings.AuditFields` thêm khóa `dailyRevenueTarget` (audit `order.settings.update`).
- Gói phụ thuộc ngược (go list): 17 gói nhập `internal/modules/order`; ci-task chạy race cho order, httpapi và plain cho các gói phụ thuộc.
- Operation OpenAPI bị chạm, oasdiff: `getOrderSettings`, `updateOrderSettings` (`OrderSettings` thêm `dailyRevenueTarget` bắt buộc trong câu trả lời, `UpdateOrderSettingsRequest` thêm trường tùy chọn): không phá vỡ. Lần đầu có thêm giá trị enum `pending_confirm` cho `getTodo` → oasdiff báo phá vỡ (response-property-enum-value-added) → bỏ, màn lấy số từ `countOrders` có sẵn (xem Khác kế hoạch).
- Chỗ dùng trên màn hình: `screens/reports/` (Dashboard, TodoBlock viết lại, TopSellers viết lại thành thẻ, mới LowStockSellers, AttentionCustomers, cover.ts; HourChart từ đường sang cột; Delta thêm `vs`), `screens/cai-dat-don/` (ô Mục tiêu doanh số ngày), `screens/don/OrderList.tsx` + `labels.ts` (`?nhom=` chọn nhóm lúc mở), `ui/Display.tsx` StatTile thêm `featured`, `extra` (mọi chỗ dùng StatTile không đổi khi không truyền), Bộ component. Dữ liệu giả test: `kenhTestkit.tsx`, `e2e/cai-dat-don.spec.ts`, `e2e/don.spec.ts` thêm `dailyRevenueTarget`.
- Câu sqlc, bảng, pha migration: `queries/ord/settings.sql` (GetOrderSettings, LockOrderSettings, UpdateOrderSettings thêm cột); migration mới `0755_order_settings_daily_target.sql` (đổi từ 0754 vì trùng số với nhánh pancake) pha mở rộng: thêm cột `daily_revenue_target bigint NOT NULL DEFAULT 0`, CHECK 0–100 tỷ (NOT VALID rồi VALIDATE như 0504), GRANT UPDATE cột cho crm_app.
- Test sẽ chạy: `internal/modules/order` (settings_test, schema_test), `internal/httpapi` (handlers_order_settings_test), gói phụ thuộc theo ci-task; console: `reports/*`, `cai-dat-don/*`, `don/labels.test.ts`, `ui/Display.test.tsx`, rồi cả `npx vitest run`, `tsc`, `eslint`, `check-ui`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` mục `platform/settings` (khi nào không dùng: cài đặt cần CHECK → bảng của module, như ord.order_settings); grep "target", "mục tiêu" trong `internal/`, `console/src`: chưa có. Màn: `ui` StatTile, Progress (chữ "x / y" không hợp ô doanh số), StatusChip, EmptyState, ErrorState, LoadingState, ProductThumb; `shell/icons` Icon; `useReportAccess`; `warehouseOptions`, `coverPicture` của products.
- Dùng lại / viết mới vì: mục tiêu ngày nằm trong `ord.order_settings` (dùng lại khóa version, idempotency, audit, câu báo ngoài khoảng của Cài đặt đơn). Số "chờ xác nhận" dùng lại `countOrders`, "Sinh nhật cần nhắn" dùng lại `listBirthdayTodo`, "Sắp hết, đang bán chạy" ghép `getSalesBestSellers` mức SKU kèm `available` (Task 587), "Khách lâu không mua" dùng `listCustomers segment=lapsed sort=total_spent`: không API mới. `StatTile` thêm `featured` thay vì viết ô riêng. `cover.ts` (Đủ bán … ngày) viết mới, sẽ dùng lại ở Task 701 (Báo cáo bán chạy). `compactMoney` dựa trên `shortMoney` có sẵn của HourChart.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.1: mục tiêu doanh số là cài đặt bán hàng của shop → module order, bảng `ord.order_settings` (một dòng mỗi tenant).
- 5.2, 5.3: không ghi, không đọc bảng của module khác.
- 5.4, 5.5, 5.6: không áp dụng: một lệnh ghi một dòng, không sự kiện, không gọi ra ngoài.
- 5.7: đọc/ghi qua `catalogRead`/`orderSettingsWrite` có sẵn (WithTenant); bảng đã có RLS (0204).
- 5.8: module order không nhập net/http; handler chỉ đổi kiểu.
- 5.9: `updateOrderSettings` đã có `IdempotencyKey`, quyền `order.settings.manage`.
- 5.10, 5.11: không áp dụng (không Valkey, không thư viện mới).
- 5.12: theo mẫu cài đặt đơn có sẵn (Task M2-15).
- 6.1: sửa khi `version` khớp (khóa dòng FOR UPDATE, khác → 409), như các cài đặt khác.
- 6.2: khóa chống trùng của `updateOrderSettings`; màn giữ khóa khi thử lại (`useWriteAction`).
- 6.3–6.9: không áp dụng: một dòng, một bảng, không việc nền, không bên ngoài.
- 6.10: tiền `int64` đồng (`bigint`), khoảng 0–100 tỷ kiểm ở Go và CHECK.
- 6.11: không áp dụng: không phải quy luật tiền/tồn của vùng rủi ro (chỉ là con số để so).
- 6.12: không dữ liệu cá nhân; audit ghi giá trị mục tiêu (không phải dữ liệu cá nhân).
- 6.13: đọc theo `order.read`, sửa theo `order.settings.manage` (máy chủ kiểm); Tổng quan chỉ gọi khi người xem có `report.sales.read` và `order.read`.

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

- Loại: M (mockup docs/mockups/ux-1612/src/tong-quan.html, ảnh anh/tong-quan-1512.png, tong-quan-390.png; chủ shop chốt 16/12/2026, đổi hành vi "bấm ô việc mở danh sách", "ô cài đặt mục tiêu ngày" đã OK)
- Việc chính: Nhân viên vào màn này để biết ngay hôm nay cần làm gì (ô Việc cần làm ngay) và bán được bao nhiêu (ô Doanh số hôm nay so cùng giờ hôm qua, mục tiêu ngày).
- Bớt: hàng chip việc nhỏ thành ô lớn có màu theo mức gấp, ẩn ô số 0; bảng Bán chạy 5 cột (size chip, còn bán được) thành thẻ danh sách gọn (hạng, ảnh, tên, số cái, doanh số), phần tồn dời sang thẻ "Sắp hết, đang bán chạy"; ô số phụ dùng số gọn ("1,8tr", "273k") như mockup, số đủ ở title. Khác mockup có chủ ý: bộ chọn kỳ vẫn dưới tiêu đề, giữ Tải lại, Hướng dẫn; dòng "tính theo ngày lên đơn · Cập nhật lúc" giữ chỗ cũ; ô "Đơn chờ đóng gói" là "Đơn chờ gửi hãng" (số có sẵn); không có dòng phụ mà máy chủ chưa có số ("5 tin chờ quá 30 phút", "hãng lấy hàng lúc 16:00", "M bán nhiều nhất"); Khách đáng chú ý chưa có dòng "khách mua lần đầu hôm nay" và không mã cứng chip VIP.
- Ảnh trước/sau: trước /private/tmp/claude-501/s/770113800155/scratchpad/t700/truoc/, sau .../t700/sau/ (màn đầu) và .../t700/full/ (cả trang)
- check-ui: Tổng quan 1512, 390 × thuong, kho: TỔNG 0 lỗi (trước) → 0 lỗi (sau); Cài đặt đơn 2 → 2 (khung cuộn ngang mục lục cài đặt, có từ trước); Đơn 2 → 2 (thanh nhóm đơn cuộn ngang, có từ trước).
- impeccable: critique hai agent độc lập. Bộ dò (detect --json, cả --no-config, --changed): 0 phát hiện. Đánh giá: 1 P1 (Khách đáng chú ý lỗi tải vẽ như rỗng) đã sửa kèm test; đã sửa F3 (Lợi nhuận so cùng giờ), F6 (ô việc cao bằng nhau), F8 (bỏ chip rộng, lý do vào dòng phụ), F10 (khung ảnh). Còn lại nhẹ, không sửa: F2 (bảng Theo ngày chỉ do dữ liệu giả; máy chủ chỉ trả byDay cho kỳ nhiều ngày), F4, F7, F11 (có từ trước, ngoài phạm vi), F5 (thứ tự dòng so trong StatTile: đổi ở ui/ ảnh hưởng mọi màn, ghi Việc phát hiện thêm), F9 (nhãn khối và danh sách trùng, nhẹ).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 1, 7: đơn chờ xác nhận = nhãn Mới của countOrders, mở /don?nhom=confirm | `Dashboard.test.tsx` "ca 1, 7 (Task 700)…"; `labels.test.ts` "groupParam" | `npx vitest run` | 3133/3133 qua (máy), CI console-check xanh |
| Ca 2: không order.read → không có ô, không gọi countOrders | `Dashboard.test.tsx` "ca 2 (Task 700)…" | như trên | qua |
| Ca 3: sinh nhật cần nhắn = số tab Cần nhắn, một lần đọc | `Dashboard.test.tsx` "ca 3 (Task 700)…" | như trên | qua |
| Ca 4: mục tiêu 25tr đặt được; thanh và chữ "đạt N%" | `TestSettings_DailyRevenueTarget`, `TestOrderSettingsAPI` ("đặt mục tiêu ngày"); `Dashboard.test.tsx` "ca 4…", "vượt mục tiêu…" | `scripts/agent/ci-task.sh` | REMOTE-TEST XANH run 49748202244 (race order, httpapi) |
| Ca 5: mục tiêu 0 → không thanh, không chữ | `TestSettings_Defaults`, `TestSettings_DailyRevenueTarget` (biên 0); `Dashboard.test.tsx` "ca 5…" | như trên | XANH |
| Ca 6: mục tiêu âm / trên 100 tỷ → 422 setting_out_of_range nêu trường | `TestSettings_OutOfRange` (2 dòng mới), `TestOrderSettingsAPI` ("mục tiêu âm"); `settingsRules.test.ts` | như trên | XANH |
| Migration không để ràng buộc NOT VALID | `TestSchemaExtendsM1Orders` | như trên | lần 1 ĐỎ ("còn 1 ràng buộc NOT VALID") → thêm VALIDATE → XANH |
| So cùng giờ hôm qua (sameHourUntil), ô Doanh số featured | `Dashboard.test.tsx` "kỳ trước cắt tới cùng giờ…", "ô Doanh số là ô chính…"; `Display.test.tsx` "ô chính (featured…" | `npx vitest run` | qua |
| Biểu đồ cột, 3 thẻ dưới, lỗi không vẽ như rỗng | `DashboardCharts.test.tsx` (15 ca), `cover.test.ts` (ca 8–10, dùng chung với Task 701) | như trên | qua |
| Giao diện | check-ui, impeccable | `npm run check-ui -- --route /bao-cao/tong-quan --route /cai-dat/don --route /don --widths 1512,390 --profiles thuong,kho` | Tổng quan 0 → 0, Cài đặt đơn 2 → 2, Đơn 2 → 2 |
| Cổng tĩnh | build, vet, golangci-lint, gen-check, oasdiff, tsc, eslint, prettier | `scripts/agent/ci-task.sh` | lần 2 ĐỎ prettier 3 tệp + `TestFlashAdmission_LimitsPerSubject` (không chạm; đếm theo cửa sổ thời gian) → prettier --write → lần 3 XANH cả hai |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Yêu cầu ghi máy chủ thêm `pending_confirm` vào `getTodo`: làm rồi bỏ, vì oasdiff coi thêm giá trị enum trong câu trả lời là thay đổi phá vỡ (cần chủ shop duyệt trong breaking-approved.yaml). Cách rẻ hơn, không cần duyệt: màn đọc nhãn "Mới" của `countOrders` (đúng số menu Đơn hàng đang dùng).
- "Sinh nhật cần nhắn" lấy từ `listBirthdayTodo` có sẵn (cùng số tab Cần nhắn của Quà sinh nhật), không thêm vào getTodo.
- Ca 7a (`newCustomers`, khách mua lần đầu hôm nay) chưa làm: cần câu dynsql mới trong tổng quan (ước 2–3 giờ). Ca 7b đổi: không mã cứng VIP; dòng khách "Lâu không mua" theo ngưỡng chủ shop đặt ở Cài đặt nhóm.

## Việc phát hiện thêm

- Khách đáng chú ý: dòng "N khách mua lần đầu hôm nay" cần số mới ở tổng quan (ca 7a).
- StatTile: mockup ux-1612 đặt dòng so (▲▼) ngay dưới số, trước dòng phụ; hiện ui/ đặt sau dòng phụ cho mọi màn (impeccable F5). Đổi ở ui/ là đổi mọi màn có ô số.
- `TestFlashAdmission_LimitsPerSubject` (internal/httpapi/admission_test.go) đỏ một lần trên GitHub (lượt 3 trả 200 thay vì 429), lần sau xanh, không đổi mã: test đếm lượt theo cửa sổ thời gian, chập chờn khi máy chậm (-race).
- Bảng Theo ngày của Tổng quan có hai cột cùng tên "Doanh số" (thanh và số), điện thoại thấy "Doanh số" cạnh thanh không số (impeccable F4, có từ Task 239).

## Reviewer

Lần 1 (Opus, OCR ủy quyền, 23/23 tệp): CẦN SỬA. Máy chủ (migration 0755, SQL, UpdateSettings, quyền) không lỗi. Một
lỗi: TodoBlock nói "Không có việc nào cần làm ngay" khi countOrders hay listBirthdayTodo còn tải hoặc lỗi. Đã sửa:
khối gom ba lần đọc, lần nào đang tải thì LoadingState, lỗi thì ErrorState có Thử lại; câu trống chỉ khi cả ba xong; test
"getTodo không có việc mà countOrders lỗi 500…". Ghi chú không bắt buộc cũng đã làm: Tổng quan dùng `useOrderSettings`
(cùng khóa bộ nhớ với màn Cài đặt đơn), sửa tên test ca 5, dời chú thích `findGroup` về đúng chỗ.

Lần 2 (Opus, 24/24 tệp gồm `orderData.ts`): phát hiện lần 1 đã sửa đúng, không phát hiện mới.

Kết luận: ĐẠT
