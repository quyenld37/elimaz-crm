# Task 581 — Tự gửi hãng B: bộ chấm luật

Kế hoạch: `../../docs/superpowers/plans/2026-11-29-crm-tu-gui-hang-de-xuat.md` (bản 2 đã chốt; mục 2–5, 8, 9 "Task B"; mở rộng M3, không có trong tệp PLAN). Nền: Task 580 (cài đặt, danh mục luật). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không đổi chữ ký nào đã có. Thêm mới:
  - `fulfillment` (`auto_dispatch_eval.go`, thuần Go): kiểu `DispatchFacts`, `DispatchCustomer`, `DispatchItem`, `DispatchAddressPeer`, `DispatchQuote`, `RuleResult`, `DispatchDecision` (phương thức `Reasons`, `Warnings`, `Result`); hằng `Outcome*` (excluded, review, dispatch, stale), `Exclude*` (status, channel, carrier), `RuleStatus*`, `MissingDataReason`; hàm `EvaluateDispatch`, `RecheckDispatch`, `HoldMinutesFor`, `DispatchQuoteFrom`, `IsVNMobile`, `HasHouseNumber`, `AddressKey`.
  - `fulfillment` (`auto_dispatch_facts.go`): `LoadDispatchFacts` (đọc trong tx của bên gọi, không gọi hãng, không khóa).
  - `order` (`dispatch_signals.go`): `DispatchWindows`, `DispatchItem`, `SameWardOrder`, `DispatchSignals`, `ReadDispatchSignals` (chỉ đọc).
  - `order.Writer.Edit` (`edit.go` `writeOrder`): thêm hành vi — câu `UpdateOrderEdit` ghi hợp tên trường đã sửa vào cột mới `ord.orders.edited_fields`; không đổi chữ ký, kết quả trả, thứ tự khóa (cùng câu UPDATE có điều kiện `version`). Chỗ gọi `UpdateOrderEdit`: 1 (`edit.go`).
- Gói phụ thuộc ngược (`go list`): `order` ← `fulfillment`, `cash`, `conversation`, `httpapi`, `internal/queries/*`, `cmd/crm`; `fulfillment` ← `cash`, `httpapi`, `cmd/crm`. Chỉ thêm ký hiệu nên không gói nào phải sửa.
- Operation OpenAPI: không chạm (bộ chấm chưa có API; danh sách "Cần duyệt" là Task 583).
- Chỗ dùng trên màn hình: không (Task 583).
- Câu sqlc, bảng, pha migration: migration `0547_order_edited_fields.sql` pha mở rộng (ADD COLUMN `ord.orders.edited_fields text[] NOT NULL DEFAULT '{}'` + GRANT UPDATE cột; index `orders_ship_ward_created` (tenant_id, xã giao, created_at) cho K8). 0545 (main: soft delete) và 0546 (Task 580 sau gộp) đã có người giữ → 0547. Câu sqlc mới `queries/ord/dispatch.sql` (4 câu: `DispatchOrderSignals`, `DispatchOrderItems`, `DispatchPendingSamePhone`, `DispatchSameWardOrders`); `queries/fulfillment/auto_dispatch_facts.sql` (4 câu: `DispatchCustomerRisk`, `DispatchRecentReturns`, `DispatchOpeningOpen`, `DispatchDefaultAccount`). Sửa câu `UpdateOrderEdit` (`queries/ord/edit.sql`) thêm tham số `fields_edited`.
- Ranh giới module: `fulfillment` thêm ngoại lệ chỉ đọc view (`tests/arch/sqlusage_test.go` `viewReadExceptions`, cột Mốc đọc của `docs/views.md`): `customer.customers_v`, `customer.customer_tags_v`, `customer.customer_tag_links_v`, `inventory.opening_status_v`. `ord.orders_v`, `ord.order_status_history_v` đã được (fulfillment gọi order). `order` đọc `catalog.variants_v` (order gọi catalog).
- Gộp main (một lần, theo luật): main đã có `0545_soft_delete_30d.sql` (Task 570) trùng số với `0545_fulfillment_auto_dispatch_changes.sql` của Task 580 (nền của nhánh này) → đổi tên thành `0546_fulfillment_auto_dispatch_changes.sql`, đúng tên worktree Task 580 đang dùng (nội dung y hệt, `diff` trống), để lượt gộp 580 và 581 khớp nhau. Mã sinh (`console/src/api`, `oas_router_gen.go`, `models.go`) sinh lại bằng `make gen`.
- Test sẽ chạy: `-run` các test mới ở `fulfillment` (`TestEvaluateDispatch*`, `TestDispatchQuoteFrom`, `TestRecheckDispatch`, `TestIsVNMobile`, `TestHasHouseNumber`, `TestAddressKey`, `TestDispatchRulesProperty`, `TestLoadDispatchFacts`, `TestLoadDispatchFactsWebChoice`), `order` (`TestReadDispatchSignals`, `TestEditRecordsEditedFields`); ci-task chạy cả gói `order`, `fulfillment` (vùng rủi ro cao: order) và gói phụ thuộc, `tests/arch`.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và tìm theo tên/việc: `textnorm.Fold` (bỏ dấu để so địa chỉ — dùng), `customer.NormalizePhone` (fulfillment không được nhập customer; K7 cần luật riêng "di động VN 10 số đầu 03/05/07/08/09" khác luật lưu SĐT — viết `IsVNMobile` trong fulfillment), `order.Get` (đơn, dòng, địa chỉ, web_shipping, carrier_note — dùng), `getAccount` (trạng thái tài khoản hãng cho A4 — dùng), `FeeQuote`/`QuoteErr*` (kết quả báo phí cho A2/A3/A6 — dùng qua `DispatchQuoteFrom`), `RuleCatalog`/`AutoDispatchSettings` của Task 580 (dùng), `testkit.OpenStaff`, `ordtest`/`invtest`/`catalogtest` để dựng dữ liệu test.
- jscpd (lượt ci-task đầu đỏ): gộp phần dựng quyết định rỗng (`newDecision`) của `EvaluateDispatch`/`RecheckDispatch`; test dùng lại `shipEnv.order` qua `orderFrom(qty, addr)` (sửa `fulfillment/env_test.go`) thay vì chép; test order dùng `setOrder` riêng (khác hình `ownerExec` của fulfillment).
- Viết mới: bộ chấm (chưa có); tín hiệu đơn của `order` (giá cần xem, yêu cầu mở, ghi chú của người tạo, trường đã sửa, đơn cùng SĐT/cùng xã) vì `order.Get` không trả và câu nằm trên bảng của order.

## Soát thiết kế

- 5.1–5.3: cột `edited_fields` thuộc `order` (schema `ord`), chỉ `order.Writer.Edit` ghi. `fulfillment` đọc order qua public API (`order.Get`, `order.ReadDispatchSignals`), khách và kho qua view công bố (ngoại lệ ghi ở trên, không nhập Go customer/inventory để tránh vòng).
- 5.4–5.6: bộ chấm không ghi gì, không gọi ra ngoài; báo phí (A2, A3, A6) và kiểm hàng giữ (H1) là dữ kiện bên gọi đưa vào (Task 582 gọi báo phí/kiểm lại ngoài transaction) — thiếu thì CHẶN "Không đủ dữ liệu".
- 5.7: mọi câu chạy trong tx tenant của bên gọi; view `security_invoker`. 5.8: không HTTP. 5.9: không đường ghi mới. 5.10, 5.11: không áp dụng (không Valkey, không thư viện mới). 5.12: theo mẫu module (sqlc, test trên PostgreSQL thật, rapid).
- 6.1: `Edit` ghi `edited_fields` trong cùng câu UPDATE có điều kiện `version` (không đọc ra Go rồi ghi lại). Bộ chấm trả `Version` của đơn đã chấm; `RecheckDispatch` so version trước khi gửi (Task 582 khóa đơn).
- 6.2–6.9: không áp dụng (chỉ đọc, không việc nền, không gọi ngoài).
- 6.10 tiền: so `int64` đồng, phần trăm bằng nhân chéo số nguyên (`discount*100 >= pct*subtotal`, `returned*10000 >= bp*finished`), không chia, không số thực.
- 6.11: test rapid: (a) thêm dữ kiện xấu (tỷ lệ hoàn, COD, ghi chú…) không bao giờ biến "cần duyệt" thành "tự gửi" (đơn điệu); (b) thiếu bất kỳ nhóm dữ kiện nào của luật CHẶN đang bật → không bao giờ "tự gửi"; (c) mọi luật trong danh mục có đúng một kết quả.
- 6.12: SĐT, địa chỉ, ghi chú không vào lý do hay giá trị đo của quyết định (sẽ vào nhật ký quyết định của Task 582): lý do dùng số đếm ("Có 1 ghi chú của khách"), không chép nội dung. Không log.
- 6.13: không áp dụng (không API).

## Quyết định thay chủ shop

- **QĐ-581-1 Chỗ đặt mã**: bộ chấm thuần Go và bộ đọc dữ kiện ở `fulfillment` (cạnh cài đặt Task 580); phần dữ liệu của đơn (giá cần xem, yêu cầu mở, ghi chú, trường đã sửa, đơn cùng SĐT/cùng xã, mẫu của dòng) là hàm chỉ đọc của `order` (chủ bảng `ord`); khách và phiên mở sổ đọc qua view công bố, thêm ngoại lệ chỉ đọc view cho `fulfillment` (như Task 100, 109, 118). Phương án khác: gói `internal/queries/...` ghép view (không trả được kiểu của fulfillment, Task 582 phải nối thêm tầng); nhập Go `customer`, `inventory` (trái `moduleCalls`).
- **QĐ-581-2 K5 "khách mới" = chưa có đơn giao xong** (spec ghi "giao + hoàn = 0"). Test thuộc tính tìm ra: khách mới chỉ có 1 đơn hoàn thì thoát cả K5 (vì đã có đơn kết thúc) lẫn K1 (1 < N = 2) → được xử lý dễ hơn khách mới tinh. Chọn chặt hơn, đúng tinh thần QĐ-TG-5; biên mục 5 "khách có 1 đơn đã giao → không còn mới" vẫn đúng. Đảo lại: một dòng trong `customerRule`.
- **QĐ-581-3 D9 (chờ gửi)** = đơn `new` hoặc `confirmed`, chưa có vận đơn hiện hành, không chờ khách, không hết hàng. Đơn web tạo ở `new` (chưa xác nhận) nên phải tính là chờ gửi; chờ duyệt giảm giá KHÔNG loại mà để D5 chặn (nhân viên thấy trong "Cần duyệt"). Xác nhận đơn trước khi tạo vận đơn là việc của Task 582.
- **QĐ-581-4 Dữ kiện bên gọi đưa vào**: báo phí (A2, A3, A6) và kiểm hàng giữ (H1) không đọc trong `LoadDispatchFacts` (báo phí gọi hãng — không gọi trong transaction; H1 kiểm lúc vào lô). Thiếu → "Không đủ dữ liệu" (CHẶN). Lỗi báo phí tạm thời (quá hạn, 429, khóa API) = thiếu dữ liệu; `address_unmapped` → A2 chặn; `rejected` → A3 chặn. `DispatchQuoteFrom` đổi `FeeQuote` sang dữ kiện.
- **QĐ-581-5 D3 ghi chú của khách** = ghi chú đơn do chính tác nhân tạo đơn ghi (`order_notes.author_id = orders.created_by`; đơn web ghi ghi chú khách bằng tác nhân dịch vụ tạo đơn) hoặc `carrier_note` khác rỗng. Ghi chú nhân viên khác thêm sau không chặn. Lý do chỉ nêu số ghi chú, KHÔNG chép 30 ký tự đầu như đề xuất (dữ liệu cá nhân sẽ vào nhật ký quyết định của Task 582, quy trình 6.12); màn "Cần duyệt" (Task 583) mở đơn để đọc.
- **QĐ-581-6 D4 đã sửa tay** = từng sửa món, giảm giá, mã giảm, phí ship hay địa chỉ (cột mới `edited_fields`, ghi trong `Writer.Edit`); sửa ghi chú hãng, người chăm, nguồn không tính. Đơn có trước migration: `{}`.
- **QĐ-581-7 K6** chỉ đếm đơn cùng người bán, cùng SĐT đã chuẩn hóa, `new`/`confirmed` chưa có vận đơn, tạo SAU mốc (đúng 24 giờ trước không tính — biên "24h01 không tính"); đơn nghi trùng (`duplicate_suspect`) chặn luôn.
- **QĐ-581-8 K8**: khóa địa chỉ = tỉnh + xã + dòng địa chỉ bỏ dấu, bỏ dấu câu (`AddressKey`); "số khách" tính cả khách của đơn; cảnh báo khi ≥ 2 khách và có khách khác có đơn hoàn ở đó trong 30 ngày; CHẶN khi một khách khác đó bị K1 (ngưỡng K1 hiện hành) hay có thẻ chặn. Hồ sơ đã gộp cùng gốc không tính là "khách khác". Tối đa 500 đơn cùng xã mỗi lần đọc.
- **QĐ-581-9 K4** đếm đơn của cả nhóm khách đang `returned` mà lần chuyển sang `returned` từ mốc `now − days` (ngày thứ 180 tính, 181 không).
- **QĐ-581-10 A1 thiếu số nhà**: có một từ chứa chữ số mà từ trước nó không phải ngõ, ngách, hẻm, kiệt, tổ, thôn, xóm, ấp, khu, khóm, đội, cụm, phường, quận. Địa chỉ nông thôn chỉ có "Thôn 3" sẽ vào "Cần duyệt" — chấp nhận (an toàn), số liệu chạy thử bóng sẽ cho biết có cần nới.
- **QĐ-581-11 A4** áp cho cả tài khoản mặc định của kho (đơn không có lựa chọn web): tài khoản không active → chặn. A6 chỉ cảnh báo khi phí thực vượt phí thu khách quá ngưỡng (phí thực thấp hơn không cảnh báo).
- **QĐ-581-12 K2 không bị P1 bỏ qua** (đúng bảng đề xuất: P1 chỉ bỏ K1, K5, D1, D2) dù đã trả đủ. Chạy thử bóng sẽ cho biết có cần thêm.
- **QĐ-581-13 Thẻ** so theo tên, không phân biệt hoa thường, bỏ khoảng trắng đầu cuối; thẻ không tồn tại = không khách nào có (QĐ-580-5). Thẻ lấy từ mọi hồ sơ trong nhóm gộp.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Đơn sạch đủ dữ kiện → vào lô, mọi luật một kết quả | `TestEvaluateDispatchClean` | `go test -race -count=1 -run '^(TestEvaluateDispatch.*\|TestDispatchQuoteFrom\|TestRecheckDispatch\|TestIsVNMobile\|TestHasHouseNumber\|TestAddressKey\|TestDispatchRulesProperty\|TestLoadDispatchFacts\|TestLoadDispatchFactsWebChoice)$' ./internal/modules/fulfillment/` | `--- PASS: TestEvaluateDispatchClean`; gói `ok … fulfillment 3.915s` |
| Bảng ca biên mục 5: K1 20%/40%/đúng 25%, N=1 không xét; K2 40%/đúng 50%; K4 2/3 lần hoàn; K5 COD 700.000/700.001đ, khách có 1 đơn giao, chỉ 1 đơn hoàn; K6 1/2 đơn, nghi trùng; K7 đủ/thiếu số, số cố định, +84; D1 1.500.000/1.500.001đ, P1 bỏ qua; D2 5 món/6 món/3 size/3 mẫu; D6 49,9%/50% và tổng giảm; A1 số nhà, chỉ ngõ, địa chỉ chưa đủ; H1; thiếu dữ liệu. (Biên ngày 180/181 của K4: `TestLoadDispatchFacts`; biên 24 giờ của K6: `TestReadDispatchSignals`; biên 29%/30% của P2: `TestEvaluateDispatchPriorities`) | `TestEvaluateDispatchBoundaries` (35 ca con), `TestEvaluateDispatchD6Total` | như trên | `--- PASS: TestEvaluateDispatchBoundaries (0.01s)`, `--- PASS: TestEvaluateDispatchD6Total` |
| Loại khỏi bộ chấm (trạng thái, kênh ≠ Website, hãng ≠ Viettel Post) | `TestEvaluateDispatchExclusions` (9 ca) | như trên | `--- PASS: TestEvaluateDispatchExclusions` |
| Ưu tiên P1 (trả đủ) chỉ bỏ K1, K5, D1, D2; K2 không bị bỏ (QĐ-581-12); P2 khách quen | `TestEvaluateDispatchPriorities` | như trên | `--- PASS: TestEvaluateDispatchPriorities` |
| Luật tắt → kết quả "tắt", không chặn | `TestEvaluateDispatchDisabledRule` | như trên | `--- PASS: TestEvaluateDispatchDisabledRule` |
| K8 cùng địa chỉ: cảnh báo/chặn, hồ sơ đã gộp không tính (QĐ-581-8) | `TestEvaluateDispatchSameAddress` (6 ca), `TestAddressKey` | như trên | `--- PASS: TestEvaluateDispatchSameAddress`, `--- PASS: TestAddressKey` |
| A2–A6, H1, H2: hãng, báo phí, tài khoản, hàng giữ, phiên mở sổ; thiếu → "Không đủ dữ liệu" | `TestEvaluateDispatchCarrierAndStock` (12 ca), `TestDispatchQuoteFrom` | như trên | `--- PASS: TestEvaluateDispatchCarrierAndStock`, `--- PASS: TestDispatchQuoteFrom` |
| Lý do tiếng Việt, không chép SĐT/địa chỉ/ghi chú (6.12) | `TestEvaluateDispatchReasonsText` | như trên | `--- PASS: TestEvaluateDispatchReasonsText` |
| Kiểm lại trước khi gửi: version đổi → stale | `TestRecheckDispatch` | như trên | `--- PASS: TestRecheckDispatch` |
| K7 SĐT di động VN, A1 số nhà | `TestIsVNMobile`, `TestHasHouseNumber` | như trên | `--- PASS: TestIsVNMobile`, `--- PASS: TestHasHouseNumber` |
| Quy luật: đúng một kết quả/luật; chặn ⇔ Cần duyệt; đơn điệu; thiếu dữ kiện không vào lô | `TestDispatchRulesProperty` (rapid) | như trên | `[rapid] OK, passed 200 tests`; `--- PASS: TestDispatchRulesProperty (0.06s)` |
| Đọc dữ kiện trên PostgreSQL thật (khách, thẻ gộp nhóm, hoàn gần, phiên mở sổ, tài khoản mặc định, lựa chọn web) | `TestLoadDispatchFacts`, `TestLoadDispatchFactsWebChoice` | như trên | `--- PASS: TestLoadDispatchFacts (2.15s)`, `--- PASS: TestLoadDispatchFactsWebChoice (1.94s)` |
| Tín hiệu đơn của order (giá cần xem, yêu cầu mở, ghi chú người tạo, đơn cùng SĐT/cùng xã) | `TestReadDispatchSignals` | `go test -race -count=1 -run '^(TestReadDispatchSignals\|TestEditRecordsEditedFields)$' ./internal/modules/order/` | `--- PASS: TestReadDispatchSignals (0.79s)`; `ok … order 2.669s` |
| `Writer.Edit` ghi `edited_fields` (D4) | `TestEditRecordsEditedFields` | như trên | `--- PASS: TestEditRecordsEditedFields (0.55s)` |
| Cổng tĩnh sau khi sửa lượt ci-task đầu (gocognit, gofumpt, gosec, nolintlint, staticcheck, jscpd) | — | `golangci-lint run ./internal/modules/fulfillment/... ./internal/modules/order/...`; `make jscpd` | `0 issues.`; `Found 0 clones.` |
| Cổng kiểm của task (cổng tĩnh + toàn bộ test: main có migration thu hẹp 0545) | cả bộ | `ci-task.sh` (từ xa, run 46258864262) | `static: success`, `test (1)…(6): success`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh cdb2a514…)` |
| Gộp main: build, vet, mã sinh không chênh | — | `make gen; go build ./...; go vet ./internal/modules/fulfillment/... ./internal/modules/order/...` | gen=0, build/vet OK |

## E2E viết sẵn, chưa chạy

(không có — e2e Go là Task 586)

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- K5 "khách mới" chỉ tính đơn đã giao (đề xuất: giao + hoàn = 0) — QĐ-581-2.
- D3 không chép 30 ký tự đầu của ghi chú vào lý do (dữ liệu cá nhân) — QĐ-581-5.

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 2).

- Lượt 1: CẦN SỬA — dòng "Bảng ca biên mục 5" của bảng bằng chứng kể ca không có trong test (K1 39%, K2 COD, D5 29/30%) và gán biên K4/K6 sai test. Đã sửa tệp task (mã không đổi), thêm 2 dòng "Khác kế hoạch".
- Lượt 2: ĐẠT, không còn phát hiện. Ảnh hưởng khớp; giải xung đột gộp main giữ đủ hai bên (0545 → 0546, views.md, sqlusage_test.go, models.go).
- Ghi chú không bắt buộc: `DispatchCustomerRisk` không lọc khách đã xóa mềm (hướng an toàn); H3 chỉ kiểm đơn có kho — xem lại nếu sau này đơn tách nhiều kho.
