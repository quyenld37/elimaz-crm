# Task 623 — Giá trị khai = tiền hàng

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (task giao thêm của điều phối 30/11, chủ shop duyệt
"sửa đi"; gốc: QĐ-622-B1 của `docs/tasks/task-622.md`). Loại việc (quy trình mục 3): A

Việc: giá trị khai (bảo hiểm) gửi hãng = TIỀN HÀNG (`Subtotal − DiscountTotal` của đơn, không gồm phí ship), thay
cho `GrandTotal`, ở mọi chỗ điền mặc định: Tự gửi hãng (báo phí + gửi) và ô "Khai giá" điền sẵn trên màn gửi hàng.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `order.Snapshot` THÊM hai trường `Subtotal`, `DiscountTotal`
  (chỉ thêm, không đổi trường cũ; mọi chỗ dựng `Snapshot` là `order.LockSnapshot` duy nhất ở `order/shipping.go`; các
  chỗ dùng — fulfillment (auto_dispatch_run/watch, area_create, area_cancel, apply_*, return_received), cash
  (payments.go, refunds/exchange.go), order/webview.go — không đổi vì chỉ đọc trường có sẵn). Hàm mới không xuất:
  `fulfillment.goodsValue`. Grep "điền mặc định giá trị khai bằng tổng đơn": Go chỉ 2 chỗ trong
  `auto_dispatch_run.go` (báo phí `dispatchQuoteTarget`: `QuoteParcel(o, 0, o.GrandTotal, st)`; gửi `adRun.ship`:
  `DeclaredValue: snap.GrandTotal`); `handlers_quotes.go`, `handlers_shipment.go` lấy giá trị người dùng gửi;
  `webcarriers.go` lấy `in.Value` website gửi — không phải mặc định, không đổi.
- Gói phụ thuộc ngược (go list): gói nhập `internal/modules/order`: cmd/crm, httpapi, httpapi/web, cash,
  cash/internal/refunds, conversation(+internal/live), fulfillment, testkit/{codtest,flashbuytest,shiptest},
  wiring/webcache, tools/loadkit — chỉ cần biên dịch lại (trường thêm, không đổi chữ ký).
- Operation OpenAPI bị chạm, oasdiff: không (màn đọc `subtotal`, `discountTotal` đã có trong `Order`).
- Chỗ dùng trên màn hình: `console/src/screens/shipping/SendForm.tsx` `initialForm` (ô Khai giá điền sẵn, cũng là thân
  lần so phí tự động lúc mở khối Vận chuyển ở `ShippingPanel.tsx`).
- Câu sqlc, bảng, pha migration: `queries/ord/orders.sql` `LockOrder` THÊM hai cột đọc `subtotal, discount_total`
  (cùng dòng FOR UPDATE, không đổi khóa; `make gen` sinh lại `order/internal/store/orders.sql.go`, `LockOrderRow` thêm
  hai trường, chỉ dùng trong gói order). Không bảng mới, không migration.
- Test sửa theo: `order/shipping_test.go` `TestLockSnapshot` (so cả struct `Snapshot` → thêm hai trường vào bản muốn).
- Test sẽ chạy: `go test -race -run '^(TestAutoDispatchFlow|TestAutoDispatchDeclaredGoodsValue)$'
  ./internal/modules/fulfillment/`; `go test -race -run '^TestLockSnapshot$' ./internal/modules/order/`; vitest `src/screens/shipping/`; tsc, eslint tệp sửa; ci-task (gói order,
  fulfillment và gói phụ thuộc).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có hàm "tiền
  hàng"); grep `Subtotal - .*Discount`, `Merchandise`: `order/webview.go` (Merchandise = Subtotal, trước giảm — khác
  nghĩa), `order/create_coupon.go`/`edit.go` (base trước mã giảm — khác nghĩa). Màn: `moneyInput` có sẵn.
- Dùng lại / viết mới vì: dùng lại `order.LockSnapshot` (thêm hai trường, đọc thêm hai cột trong cùng câu khóa), `QuoteParcel`
  (giữ `max(…, 0)`), `moneyInput`. Viết mới `goodsValue` (một dòng, riêng luật khai giá của fulfillment — không đặt
  vào order vì là luật gửi hãng, không phải luật đơn).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.x ranh giới module: fulfillment đọc tiền của đơn qua public API `order.LockSnapshot`/`order.Order` (không đọc bảng
  `ord.orders`). Không SQL mới, không migration, không mã lỗi mới, không quyền mới; mục còn lại không áp dụng: chỉ đổi
  con số mặc định truyền vào đường có sẵn.
- Tiền: `int64` đồng; `Subtotal − DiscountTotal` ≥ 0 nhờ CHECK của `ord.orders` (discount ≤ subtotal qua net_amount ≥ 0)
  và vẫn chặn âm bằng `max(…, 0)`. Đơn giảm hết (tiền hàng 0) → khai 0 → luật QĐ-618-2 giữ nguyên: SPX từ chối
  `spx_declared_value_required` trước khi gọi mạng (đường Tự gửi: lỗi nghiệp vụ → "Cần duyệt").
- 6.1–6.13 đồng thời: không áp dụng phần mới — số đọc dưới khóa đơn có sẵn (nhóm 7 ADR-46) cùng `GrandTotal` cũ;
  báo phí (đọc `order.Order`) và gửi (ảnh chụp dưới khóa) cùng công thức nên `input_hash` của báo phí khớp lúc gửi như
  trước; đơn đổi tiền giữa hai bước → báo phí cũ (`ErrQuoteStale`) như trước.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Tự gửi: 2 × 315.000, ship 30.000, giảm 0 → khai 630.000 (báo phí và gửi) | `TestAutoDispatchDeclaredGoodsValue/không_giảm` | `go test -race -count=1 -v -run '^(TestAutoDispatchFlow\|TestAutoDispatchDeclaredGoodsValue)$' ./internal/modules/fulfillment/` | `--- PASS: TestAutoDispatchDeclaredGoodsValue/không_giảm (0.65s)`; trước khi sửa mã: `giá trị khai gửi 660000, báo phí 660000; muốn 630000` |
| Tự gửi: giảm 50.000 → khai 580.000 | `TestAutoDispatchDeclaredGoodsValue/giảm_50.000` | như trên | `--- PASS: …/giảm_50.000 (0.65s)`; trước: `gửi 610000, báo phí 610000; muốn 580000` |
| Luồng Tự gửi cũ khai tiền hàng (250.000), không tổng đơn (280.000) | `TestAutoDispatchFlow` | như trên | `--- PASS: TestAutoDispatchFlow (0.69s)`; trước: `giá trị khai gửi 280000 … muốn tiền hàng 250000` |
| `LockSnapshot` trả `Subtotal`, `DiscountTotal` đúng | `TestLockSnapshot` | `go test -race -count=1 -run '^TestLockSnapshot$' ./internal/modules/order/` | `ok elimaz.com.vn/crm/internal/modules/order 2.173s` (lượt ci-task 1 đỏ ở đây trước khi sửa bản muốn) |
| Màn: ô Khai giá điền sẵn tiền hàng (630.000 / 580.000 / thiếu discountTotal / giảm hết → 0), thân so phí `declaredValue` đúng | `SendForm.test.ts` (4 ca), `ShippingPanel.test.tsx` "khai giá điền sẵn = tiền hàng sau giảm…" | `cd console && npx vitest run src/screens/shipping/` | `Tests 77 passed (77)`; trước khi sửa: `declaredValue: 610000` ≠ 580000 |
| tsc, eslint | — | `npx tsc --noEmit`; `npx eslint <tệp sửa>` | không lỗi |
| Cổng tĩnh + test gói bị ảnh hưởng (order, fulfillment -race; httpapi, cash, carrier, cmd/crm…) | — | `ci-task.sh` (lượt 2; lượt 1 đỏ: jscpd ở test màn mới lặp test cũ, `TestLockSnapshot` — đã sửa) | `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46395591822`; `CI-TASK XANH (từ xa trên github…)` |
| Mã sinh khớp nguồn | — | `make gen` + `git status` | chỉ `order/internal/store/orders.sql.go` đổi theo `queries/ord/orders.sql` |

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

- QĐ-623-1 (lấy tiền hàng ở lõi): thêm `Subtotal`, `DiscountTotal` vào `order.Snapshot` (đọc thêm hai cột trong câu
  khóa `LockOrder` có sẵn) thay vì đọc lại đơn bằng `order.Get` trong `ship`. Vì sao: một lần đọc dưới cùng khóa, đúng
  public API của order, không SQL mới. Phương án khác: `order.Get` thêm một truy vấn. Đảo ngược dễ.
- QĐ-623-2 (đơn giảm hết, tiền hàng 0): khai 0 (không âm), không thay bằng tổng đơn hay COD; hãng bắt buộc khai (SPX)
  từ chối theo QĐ-618-2 → Tự gửi đưa đơn sang "Cần duyệt", màn gửi tay báo lỗi `spx_declared_value_required`. Hãng giả
  không kiểm khai giá nên ca 0 chỉ có test ở màn (`SendForm.test.ts`) và ở adapter SPX (có sẵn, Task 618).
- QĐ-623-3 (công thức): `subtotal − discountTotal` (discountTotal = giảm dòng + giảm đơn + mã giảm, theo `Order`),
  không trừ tiền đã trả trước, không cộng phí ship. Màn coi `discountTotal` thiếu là 0 (máy chủ luôn gửi).

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Lượt 1: ĐẠT, không phát hiện phải sửa. Ghi chú đã xử lý: dòng "Câu sqlc" của mục Ảnh hưởng ghi sai "không" (sửa:
LockOrder thêm hai cột, mã sinh đổi theo); chú thích `quoteTarget` (`auto_dispatch_run.go:333`) còn ghi "tổng tiền đơn"
(sửa thành tiền hàng `goodsValue`). Tệp đã đọc: diff 12 tệp; SendForm.tsx 1–224, ShippingPanel.test.tsx 1–715,
SendForm.test.ts toàn bộ, auto_dispatch_run.go 280–779, auto_dispatch_run_test.go 100–412, order/shipping.go 1–94,
order/shipping_test.go 160–229, donTestkit.tsx 50–149, orders.sql/orders.sql.go qua diff, ci-623.log.

Kết luận: ĐẠT (lượt 2, sau khi sửa hai ghi chú; phần mã chạy được không đổi). Tệp đã đọc: SendForm.tsx 1–225,
SendForm.test.ts 1–34, ShippingPanel.test.tsx 1–715, order/shipping_test.go 175–214; qua diff: auto_dispatch_run.go,
auto_dispatch_run_test.go, order/shipping.go, orders.sql.go, queries/ord/orders.sql, docs/carriers/spx.md,
docs/tasks/task-622.md, docs/tasks/task-623.md. Không có phát hiện phải sửa. Ghi chú không bắt buộc: `TestLockSnapshot`
dùng đơn mẫu không giảm nên tự nó không phân biệt cột giảm giá — ca `giảm_50.000` của fulfillment đã bù (đường gửi lấy
số từ snapshot).

## Gộp vào main

- Nhánh `task-623` tách từ đúng HEAD của main lúc gộp (ee5df347, merge Task 622), nên `git merge --no-ff --no-commit`
  không có xung đột, không tệp nào cần giải tay. Tệp task do `new-task.sh` tạo từ mẫu (chưa theo dõi) được xóa trước khi
  gộp để bản của nhánh vào nguyên vẹn.
- Mã sinh `internal/modules/order/internal/store/orders.sql.go` lấy nguyên từ nhánh (nguồn `queries/ord/orders.sql`
  cùng đổi; main không đổi hai tệp này từ điểm tách).
- Kiểm trên máy: `go build ./...` và `go vet ./internal/modules/order/... ./internal/modules/fulfillment/...` qua.
- Test từ xa: `merge-test.sh` cây `b693e40b`, gói order, fulfillment, cmd/crm, httpapi, tests/arch (-race: order,
  fulfillment) — kết quả ghi bên dưới.
- Reviewer (gộp): ĐẠT lượt 1, không phát hiện phải sửa. Đã đối chiếu diff đã stage với `git diff main...task-623`
  (cùng 12 tệp, chỉ chênh mục này); grep `DeclaredValue:`/`grandTotal` trong internal, cmd, console: không còn chỗ khai
  mặc định bằng tổng đơn (`handlers_quotes.go`, `handlers_shipment.go`, `webcarriers.go` nhận số người dùng/website gửi);
  mã sinh `LockOrderRow` khớp câu SQL và cột NOT NULL ở migration 0117.
- Kết quả test từ xa: `MERGE-TEST XANH (github)`, run https://github.com/quyenld37/elimaz-crm/actions/runs/46401994803
  (cổng tĩnh + 6 phần test xanh, 51 phút máy). Không có test chập chờn.
