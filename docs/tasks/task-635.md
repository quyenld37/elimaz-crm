# Task 635 — UI ux-2911 SV-A: máy chủ đơn hàng (nhãn Nhanh, đếm nhóm, thao tác nhiều đơn)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md` (đợt UI/UX ux-2911, mục SV-A của đề bài `trien-khai-ui-2911.md`; mockup `doi-chieu-nhanh.html`, `nhom-don.html` nhánh `mockup/ux-2911-30-11`). Nhánh gốc `ui-2911`. Điều kiện "M1–M5 đóng" của M6 được miễn (chủ shop 27/11). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ THÊM, không đổi chữ ký cũ. `orderview`: thêm `CancelKind` + 4 hằng + `CancelKinds()` + `CancelKindOf`, `GroupKey` + 6 hằng + `Groups()` + `GroupOf` + `GroupLabels` + `NeedsAttention`. `queries`: thêm `OrderFilter.CancelKinds`, `OrderListRow.CancelKind`, `OrderCountsResult`, `OrderCounts`; `OrderLabelCounts` giữ chữ ký (2 chỗ gọi: `handlers_counts.go` CountOrders, GetTodo) và gọi `OrderCounts`. `reporting/labels.go` (không xuất): chữ `out_of_stock` "Hết hàng"→"Chờ hàng", `returning` "Đang chuyển hoàn"→"Đang hoàn" (theo 10-thuat-ngu chốt 29/11).
- Gói phụ thuộc ngược (go list): `internal/queries/orderview` ← `queries`, `queries/weborders`, `httpapi`, `httpapi/web`, `modules/order`, `modules/order/internal/state`, `modules/reporting`; `internal/queries` ← `httpapi`, `modules/reporting`, `modules/conversation/internal/templates`.
- Operation OpenAPI bị chạm, oasdiff: `listOrders` thêm tham số tùy chọn `cancelKind` (mảng); `OrderListItem` thêm trường tùy chọn `cancelKind` (chỉ listOrders điền; `OrderDuplicate` dùng chung schema nhưng `orderListItemOut` không điền, như `cancelReason` hiện nay); `countOrders` (`OrderCounts`) thêm hai trường trả về `groups`, `cancelKinds`. Schema mới `OrderCancelKind`, `OrderGroup`. Chỉ thêm → oasdiff không phá vỡ.
- Chỗ dùng trên màn hình: chỉ mã sinh `console/src/api/**` (make gen). Màn `screens/don` thuộc task UI-DON: dùng `groups`/`cancelKinds`/`cancelKind` thay bảng gộp ở `labels.ts` (ghi Việc phát hiện thêm), task này không sửa màn.
- Câu sqlc, bảng, pha migration: không câu sqlc, không migration. Câu dựng lúc chạy `orders_dynsql.go` (điều kiện loại hủy, cột loại hủy đọc từ `o.cancel_reason`, `o.cancelled_via_carrier` đã có trong `ord.orders_v` từ 0551), `order_counts_dynsql.go` (GROUP BY thêm hai cột của đơn hủy).
- Test sẽ chạy: `orderview` (cả gói, thuần), `queries` -run các test đếm/lọc mới và cũ của đơn, `httpapi` -run `TestCountOrders…`/`TestOrderRead_List…` liên quan, `reporting` -run test nhãn; cả gói ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có gì về nhãn đơn); tìm "cancel_reason", "cancelled_via_carrier", "Labels()", "groupOf", "ORDER_GROUPS", "CANCEL_CHIP".
- Dùng lại / viết mới vì: dùng lại `orderview` (nguồn duy nhất của nhãn gộp, doc.go) — loại hủy và nhóm Nhanh đặt cạnh `Label` ở đó; dùng lại `orderWhere`/`orderCountSQL` (một bộ điều kiện cho danh sách và đếm), `OrderLabelCond` không đổi. Bảng nhóm và chip hủy hiện chỉ có ở màn (`labels.ts`, Task 564) — chuyển nguồn về máy chủ để màn, báo cáo cùng một bảng; màn bỏ bản của mình ở task UI-DON.

## Soát thiết kế

- 5.1–5.3: chỉ đọc `ord.orders_v` (view của order, đã có cột `cancel_reason`, `cancelled_via_carrier`) trong gói đọc `internal/queries`; không bảng mới, không ghi.
- 5.4–5.6, 5.9: không áp dụng: chỉ đọc, không đường ghi, không gọi ra ngoài.
- 5.7: mọi câu chạy trong `readOrders` (tenancy.WithTenant + người bán mặc định, ADR-29) như listOrders hiện có.
- 5.8: `orderview` thuần, không HTTP; handler chỉ đổi khóa sang kiểu gen.
- 5.10, 5.11: không áp dụng (không Valkey, không thư viện mới).
- 5.12: theo mẫu `orderview.Label` + `OrderLabelCond` (một hàm Go là nguồn, điều kiện SQL khớp từng nhánh, test so hai bên trên PostgreSQL thật).
- Tiền: không áp dụng. Quyền: listOrders, countOrders giữ `order.read`.
- 6.x (đồng thời): chỉ đọc một câu trong một transaction đọc; số nhóm cộng từ cùng một lần đếm 17 nhãn nên tổng nhóm = total trong cùng câu trả lời; số loại hủy cộng lại = số nhãn `cancelled` cùng câu. Không khóa, không ghi.
- An toàn dữ liệu: `cancel_reason` NULL ở đơn hủy (dữ liệu cũ) → "Khách hủy" như lý do `other`, để tổng loại hủy luôn bằng số đơn hủy (test rapid).

## Quyết định thay chủ shop

- **QĐ-635-1 (thao tác nhiều đơn, HV14):** KHÔNG thêm lệnh máy chủ "nhiều đơn". Mockup `nhom-don.html` ghi HV14 "đã có trong mã" và trạng thái bận "Đang xác nhận 2/3… mỗi đơn đọc lại phiên bản rồi gửi lần lượt": màn gọi lần lượt lệnh từng đơn có sẵn (`confirmOrder`, `updateOrder` careBy; khóa chống trùng riêng từng đơn, Task 564), mỗi lệnh trả kết quả/mã lỗi riêng của đơn đó (vd `needs_approval` → "Đơn đang chờ duyệt giảm giá"); in nhãn/phiếu nhặt nhiều đơn đã có `createLabelBatch`, `getPickingList` (theo mã vận đơn trong dòng danh sách). Một lệnh gộp sẽ mất tiến độ từng đơn mà mockup vẽ, và thêm một đường ghi ở vùng rủi ro cao order mà không thêm khả năng. Phương án khác: `POST /orders/bulk-confirm` trả mảng kết quả — dễ thêm sau nếu cần (chỉ thêm).
- **QĐ-635-2 (loại hủy):** 4 loại theo 10-thuat-ngu (chốt 29/11): `customer` Khách hủy, `out_of_stock` Hết hàng, `system` Hệ thống hủy (nháp quá hạn, đơn trùng), `carrier` HVC hủy (cờ `cancelled_via_carrier`, đè lý do). Lý do rỗng (dữ liệu cũ) và `unreachable`, `wrong_info`, `other` → Khách hủy (như bảng `CANCEL_CHIP` màn đang dùng), để tổng 4 loại luôn bằng số đơn hủy. Chỉ đơn `cancelled`; đơn `cancel_requested` không có loại (nhãn "Đang yêu cầu hủy"). "Hãng hủy" đã lưu được từ Task 593 (cột `cancelled_via_carrier`, migration 0551) — không cần migration.
- **QĐ-635-3 (đếm theo nhóm):** máy chủ trả `groups` (6 nhóm, số, số cần xử lý, nhãn con) cộng từ chính số 17 nhãn của cùng câu đếm (tổng nhóm = total); nhãn cần xử lý: chờ duyệt giảm giá, chờ hàng, thất bại, đang yêu cầu hủy (doi-chieu-nhanh mục 3, như `ATTENTION` của màn). Không thêm tham số `group` cho listOrders: màn lọc bằng `label` lặp lại theo `groups[].labels`.
- **QĐ-635-4 ("Đang xác nhận", "chờ duyệt giảm"):** giữ là chip suy ra ở màn (QĐ-564-6): "Đang xác nhận" = nhãn `new` có `careBy`; "chờ duyệt giảm" = nhãn `awaiting_discount_approval` (nằm trong nhóm Xác nhận, tô đỏ). Không thêm trạng thái hay nhãn máy chủ.
- **QĐ-635-5 (chữ nhãn báo cáo):** báo cáo theo trạng thái (`reporting/labels.go`) đổi "Hết hàng" → "Chờ hàng", "Đang chuyển hoàn" → "Đang hoàn" cho khớp màn đơn và 10-thuat-ngu; khóa dòng không đổi.
- **QĐ-635-6 (spec):** 10-thuat-ngu đã có mục "Nhãn trạng thái đơn theo Nhanh" và Q08 đã đóng 29/11 (README, 11-kich-ban-kiem-thu DH16: 10%, Chủ + Quản lý) — không sửa thêm. Sửa câu ở 05-du-lieu-erd mục ba trục (dòng 308: "Đang chuyển hoàn" → Chờ hàng/Đang hoàn/Đã hoàn, 6 nhóm, 4 loại hủy). Thư mục spec ở ngoài repo CRM (không có git), sửa thẳng tệp.
- **QĐ-635-7 (ảnh 2 món):** đã có từ Task 576 (`thumbnails`, `lineCount` của listOrders) — không làm lại.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Loại hủy theo Nhanh đúng bảng (HVC đè lý do; out_of_stock → Hết hàng; draft_expired, duplicate → Hệ thống; còn lại kể cả rỗng → Khách); mọi cặp ra đúng một loại | `TestCancelKindOf_Table`, `TestCancelKindOf_AlwaysKnown` (rapid) | `go test -count=1 ./internal/queries/orderview/` | `ok elimaz.com.vn/crm/internal/queries/orderview 0.443s` |
| 6 nhóm Nhanh phủ đủ 17 nhãn, mỗi nhãn một nhóm, đúng thứ tự; nhãn cần xử lý đúng 4 nhãn | `TestGroups_CoverLabels`, `TestNeedsAttention` | như trên | như trên |
| Đếm loại hủy trên PostgreSQL thật = số dòng lọc loại đó; tổng loại = nhãn cancelled (7); đang yêu cầu hủy không có loại; dòng danh sách mang CancelKind chỉ khi cancelled; lọc loại "hoặc", cùng nhãn "và"; loại lạ → ErrInvalidOrderFilter; tenant B ra 0 | `TestOrderCounts_CancelKinds` | `go test -race -count=1 -run '^(TestOrderCounts_CancelKinds\|TestOrderLabelCounts)$' ./internal/queries/` | `ok elimaz.com.vn/crm/internal/queries 3.328s` |
| Đếm 17 nhãn cũ không đổi sau khi thêm cột GROUP BY | `TestOrderLabelCounts` (có sẵn) | như trên | như trên |
| countOrders trả 6 nhóm đúng thứ tự, tổng nhóm = total, Xác nhận có 1 cần xử lý (chờ duyệt giảm), nhãn con đúng; 4 loại hủy cộng = nhãn cancelled; listOrders `cancelKind` lọc một/nhiều loại, trả `cancelKind` chỉ ở đơn hủy; loại lạ → 400 | `TestOrderAPI_NhanhGroups` | `go test -race -count=1 -run '^TestOrderAPI_NhanhGroups$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 2.760s` |
| countOrders, getTodo cũ không đổi | `TestCountsAPI_Orders`, `TestTodoAPI` (có sẵn) | `go test -race -count=1 -run '^(TestOrderAPI_NhanhGroups\|TestCountsAPI_Orders\|TestTodoAPI)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 3.621s` |
| Chữ báo cáo theo trạng thái: Chờ hàng, Đang hoàn; đủ chữ 17 nhãn | `TestRowLabel_StatusNhanh` | `go test -count=1 -run '^TestRowLabel_StatusNhanh$' ./internal/modules/reporting/` | `ok elimaz.com.vn/crm/internal/modules/reporting 1.239s` |
| Mã sinh khớp nguồn; console biên dịch với kiểu mới | — | `make gen` rồi `git status`; `cd console && npx tsc --noEmit` | chỉ các tệp sinh dự kiến đổi; tsc exit 0 |
| Cổng kiểm của task (cổng tĩnh + test gói đổi và phụ thuộc, từ xa trên github) | ci-task | `scripts/agent/ci-task.sh` | lượt 1 (run 46840068591): test 6/6 xanh, cổng tĩnh đỏ (exhaustive, funlen, gocognit, nolintlint, 2 đoạn trùng jscpd) → sửa; lượt 2 (run 46843210881): test 6/6 xanh, cổng tĩnh đỏ chỉ gofumpt một tệp test → gofumpt; lượt 3 (run 46845557335): static + test 6/6 xanh — `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 98fd577e)` |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Cho UI-DON (màn `screens/don`): dùng `countOrders.groups` (số, `attention`, `labels`) thay bảng `ORDER_GROUPS`/`ATTENTION` của `labels.ts`; nhãn con nhóm Hủy dùng `countOrders.cancelKinds` + lọc `listOrders?label=cancelled&cancelKind=…`; chip đơn hủy đọc `cancelKind` của dòng thay `CANCEL_CHIP` (bỏ bảng ở màn — "chuyển cách mới thì xóa cách cũ"). Chi tiết đơn (`getOrder`) chưa trả `cancelKind` (màn vẫn tự suy từ `cancelReason` + `cancelledViaCarrier`): thêm nếu UI-DON cần.
- Chữ "Đang chuyển hoàn" còn ở trạng thái vận đơn và câu sửa trạng thái (`fulfillment/internal/shipstate/status.go:74`, `fulfillment/correction.go:247`, `cash/consumer.go:34-35`; vùng giao hàng/tiền, ngoài SV-A; cũng đã ghi ở Task 564): đổi "Đang hoàn" nếu muốn một tên ở mọi nơi.
- Xuất Excel đơn (mockup ghi "cần máy chủ thêm nếu muốn giữ"): ngoài phạm vi SV-A, chưa làm.

## Reviewer

Kết luận: ĐẠT (reviewer opus, 02/12, lượt 1, trên phần đã stage sau khi gộp ui-2911 — không có gì mới). Không có phát hiện phải sửa. Reviewer đã kiểm riêng: `cancelKindCond` khớp từng nhánh `CancelKindOf` kể cả lý do NULL (bốn điều kiện loại trừ nhau, phủ mọi đơn cancelled); hai cột GROUP BY mới không tách nhóm của đơn không hủy, 17 nhãn cũ không đổi; tổng loại hủy = nhãn cancelled; chỉ hằng ghép vào SQL; tenant/người bán giữ nguyên. Ghi chú không bắt buộc: chữ "Đang chuyển hoàn" của vận đơn (đã ghi Việc phát hiện thêm).

Tệp reviewer đọc hết: docs/tasks/task-635.md; internal/queries/orderview/nhanh.go, nhanh_test.go, label.go; internal/queries/order_cancel_kind_dynsql_test.go, order_counts_dynsql_test.go (phụ trợ); phần diff của internal/queries/orders_dynsql.go, order_counts_dynsql.go, internal/httpapi/handlers_counts.go, handlers_order_read.go, internal/modules/reporting/labels.go, openapi/openapi.yaml, console/src/api/types.gen.ts; internal/httpapi/handlers_order_nhanh_test.go, internal/modules/reporting/labels_test.go. Không có tệp màn hình bị sửa (chỉ mã sinh console/src/api).

## E2E viết sẵn, chưa chạy

(không có: kế hoạch không có e2e cho phần này; đủ ca ở test gói queries, orderview, httpapi, reporting)
