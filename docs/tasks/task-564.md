# Task 564 — M2 Đơn sang ui/ + API đếm đơn

Kế hoạch: rà UI 29/11 bản 2 (bảng `de-xuat-task-ui-2911.md` dòng M2, mockup `docs/mockups/ux-2911/man-chinh.html` mục 3, 4; `doi-chieu-nhanh.html` đã chốt "theo đề xuất cả"); API đếm đơn là `countOrders` của Task 576 (đã có trên main, nhánh này đã gộp main một lần để lấy). Loại việc (quy trình mục 3): A

Phạm vi làm: HV5 (6 nhóm của Nhanh + số đếm + nhãn con), HV14 (chọn nhiều đơn: Xác nhận, Giao cho), HV15 (khung chi tiết bên phải), HV16 (Hủy vào "Thêm ▾"), N1 (nhãn theo Nhanh), chuyển Đơn (danh sách, chi tiết, hộp thoại hủy/sửa/trả/nhận hàng trả, đơn trùng, thẻ phiếu trả), Yêu cầu về đơn, Lên đơn (phần bị lint chặn) sang `src/ui`.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ THÊM, không đổi chữ ký: `queries.OrderListRow.CancelReason` (trường mới, chỗ dùng duy nhất `handlers_order_read.go` listOrders; struct literal có tên trường nên không gãy). `scanOrderListRow` thêm một cột cuối (`o.cancel_reason`) ở `orderListSelect`; chỉ `OrderList` gọi nó.
- Gói phụ thuộc ngược (go list): `internal/queries` ← httpapi, cmd/crm, tests (không gói nào đọc trường mới ngoài httpapi).
- Operation OpenAPI bị chạm, oasdiff: `listOrders` thêm `cancelReason` (không bắt buộc) vào schema `OrderListItem` — chỉ thêm, không phá. `countOrders` (Task 576) dùng nguyên, không sửa. Console `src/api/types.gen.ts` sinh lại bằng `make gen`.
- Chỗ dùng trên màn hình: `/don` (OrderList, OrderQuickView mới), `/don/:id` (OrderDetail + CancelDialog, EditOrderDialog, ReturnDialog, ReturnsCard), `/don/trung` (DuplicatePairs), `/don/yeu-cau[/:id]` (RequestList, RequestDetail, StatusPanel, Thread), `/don/moi` (OrderForm, AddressFields, CouponField, CustomerPicker); thành phần chung `ui/DataTable` thêm `rowClass`; `ReceiveReturnCard` (trang kho, cùng tệp ReceiveReturnDialog) đổi nút/chip sang ui. `labels.ts` bỏ `LABEL_BAR`, `labelChip`; thêm `ORDER_GROUPS`, `groupOf`, `groupCounts`, `attentionByGroup`, `rowChip`. `requestRules.ts` bỏ `statusChip`, thêm `statusTone`. Chỗ dùng `STATUS_TEXT` của `labels.ts` ở inbox (CustomerCard, TagSuggestion) không đổi. `eslint-legacy-ui.json` giảm 8 + 4 + 4 tệp.
- Câu sqlc, bảng, pha migration: không migration, không bảng mới, không sqlc; chỉ SQL dựng lúc chạy `orders_dynsql.go` (đọc thêm cột có sẵn của view `ord.orders_v`).
- Test sẽ chạy: `TestOrderRead_ListCancelReason` (mới, httpapi), cả gói httpapi, queries ở ci-task; vitest `src/screens/don`, `src/screens/order-requests`, `src/screens/len-don`, `src/ui/DataTable`; tsc, eslint. Không e2e, không Playwright.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có gì liên quan tới nhãn đơn); `orderview.Label` (nguồn nhãn, giữ nguyên 17 nhãn); `queries.OrderLabelCounts`/`countOrders` (Task 576) cho số đếm; `ui/` (DataTable, Tabs, FilterBar, BulkBar, PageHeader, Steps, ActionMenu, Dialog, Drawer, FormDialog, Notice, PageState, StatusChip, Money, Select, TextField, RadioGroup, Button); `useWriteAction` cho mọi lệnh ghi; `coverPicture` (products) cho ảnh món.
- Dùng lại / viết mới vì: dùng lại hết ở trên. Viết mới `orderActions.ts` (chuyển `sendAct` từ OrderDetail ra để danh sách cũng gọi — một nguồn, không chép). `rowChip`/`ORDER_GROUPS` viết ở `labels.ts` cạnh bảng nhãn (một nơi quyết chữ và nhóm). `DataTable.rowClass` thêm vào thành phần chung thay vì làm bảng riêng cho dòng tô nền realtime. Không dùng lại `CountLabel` (nhãn lọc cũ) cho danh sách đơn/yêu cầu vì đã có `Tabs` có số; `CountLabel` còn dùng ở màn khác nên giữ tệp.

## Soát thiết kế

- 5.1 Chủ dữ liệu: không dữ liệu mới. `cancel_reason` đã là cột của `ord.orders` (module order), đọc qua `ord.orders_v`.
- 5.2 Không ghi bảng module khác: server chỉ thêm một cột đọc. Console ghi qua API đã có (confirmOrder, updateOrder, cancelOrder…).
- 5.3 Đọc qua view: `orders_v` đã có cột `cancel_reason` (migration 0205/0330), không đọc thẳng bảng.
- 5.4, 5.5, 5.6: không áp dụng: không việc nền, không sự kiện, không gọi ra ngoài.
- 5.7 Ngữ cảnh shop: `OrderList` vẫn trong `tenancy.WithTenant` + `seller_id` của người bán mặc định (không đổi); test `TestOrderRead_TenantIsolation` có sẵn bao phủ; test mới kiểm đơn hủy hiện đúng `cancelReason`, đơn chưa hủy không có.
- 5.8 Nghiệp vụ không biết HTTP: chỉ lớp httpapi đổi sang `gen`.
- 5.9 Đường ghi: không thêm đường ghi; thao tác nhiều đơn (HV14) gọi lần lượt từng đường ghi có sẵn, mỗi đơn một khóa chống trùng riêng, máy chủ kiểm quyền và trạng thái từng đơn (`x-permission` có sẵn).
- 5.10 PostgreSQL là nguồn sự thật: không dùng Valkey. 5.11 không thêm thư viện. 5.12 theo module mẫu (đọc: handler mỏng + view).
- 6.1 Hai yêu cầu cùng lúc: thao tác nhiều đơn đọc `version` của từng đơn ngay trước khi ghi, máy chủ so version; đơn bị người khác sửa trả 409 → ghi vào báo cáo "đơn chưa làm được" kèm lý do, không ghi đè. 6.2 Gửi lại: mỗi đơn qua `useWriteAction` (khóa riêng, giữ khi thử lại). 6.3–6.9: không áp dụng (không khóa nhiều bảng, không transaction mới). 6.10 tiền: hiển thị `int64` đồng qua `Money`, không tính toán mới. 6.12 dữ liệu cá nhân: `cancelReason` không phải dữ liệu cá nhân; mã đơn, tên khách trong báo cáo thao tác nhiều đơn chỉ hiện trên màn, không vào log. 6.13 quyền: nút Xác nhận/Giao cho khóa kèm lý do khi thiếu `order.confirm`/`order.update` (máy chủ vẫn chặn).

## Quyết định thay chủ shop

- **QĐ-564-1 (số đếm nhóm):** máy chủ trả 17 nhãn (Task 576), màn tự gộp 6 nhóm Nhanh ở `ORDER_GROUPS`; không thêm API gom. "Chờ duyệt giảm giá" là một nhãn nằm trong nhóm Xác nhận (chip tô đỏ), không là nhóm riêng. Nhãn cần xử lý (chờ duyệt giảm giá, chờ hàng, thất bại, đang yêu cầu hủy) hiện số đỏ trong nhóm của chúng. Phương án khác: thêm API gom nhóm — bỏ vì chủ shop đã dặn "dùng API 576".
- **QĐ-564-2 (thao tác nhiều đơn HV14):** làm Xác nhận và Giao cho (người phụ trách). "In phiếu" để M3 (in phiếu là việc của vận đơn, thuộc Giao hàng). Mỗi đơn đọc lại version rồi ghi lần lượt, báo "đã làm n đơn" và liệt kê đơn không làm được kèm lý do; đơn lỗi vẫn được chọn để làm lại.
- **QĐ-564-3 ("HVC hủy"):** kiểm CRM: đơn hủy qua hãng (cancel_requested → cancelled) giữ lý do nhân viên chọn; không có lý do "hãng hủy" riêng và cũng chưa có đường nào để hãng tự hủy đơn (việc đó là N3 của M3). Thêm lý do mới cần migration CHECK `orders_cancel_reason_q18_check` ở vùng rủi ro cao (order) và đường hãng hủy chưa tồn tại → KHÔNG thêm ở M2; màn hiện Khách hủy / Hết hàng / Hệ thống hủy theo lý do, còn "HVC hủy" làm cùng N3. Đơn hủy không có lý do hiện "Đã hủy". Dễ đảo ngược: thêm một dòng ở `CANCEL_CHIP` khi N3 có lý do mới.
- **QĐ-564-4 (hoàn một tên):** nhãn đơn `returning` đổi "Đang chuyển hoàn" → "Đang hoàn", `returned` giữ "Đã hoàn"; chữ trong lịch sử đơn đổi theo. Vận đơn, màn Nhận hàng hoàn, cài đặt hãng (`shipmentRules`, `CorrectionDialog`, `carrierRules`) thuộc M3 nên chưa đổi (ghi ở Việc phát hiện thêm).
- **QĐ-564-5 ("Chờ hàng"):** nhãn `out_of_stock` (đơn Mới chờ hàng) hiện "Chờ hàng"; "Hết hàng" chỉ cho đơn hủy lý do out_of_stock. Lý do hủy `out_of_stock` trong hộp hủy vẫn ghi "Hết hàng".
- **QĐ-564-6 ("Đang xác nhận"):** chip suy ra ở màn: nhãn `new` mà đơn đã có người phụ trách (`careBy`); không đổi dữ liệu, không thêm trạng thái. Nhãn lọc/đếm vẫn là `new`.
- **QĐ-564-7 (khung bên HV15):** dùng `Drawer` của ui (bấm mã đơn hoặc "Xem nhanh" ở ⋯); trên điện thoại thành tấm trượt; có "Mở trang đầy đủ". Bấm cả dòng không mở (DataTable chưa có bấm dòng; tránh bẫy bấm nhầm khi chọn nhiều).
- **QĐ-564-8 (cột danh sách):** Thu khách gộp Tổng và COD ("COD" hay "Đã cọc …" dưới số, cọc = tổng − COD); Món hiện ≤2 ảnh + "+n" (từ `thumbnails`, `lineCount` của Task 576); cột Nguồn chuyển vào khung lọc (thẻ có ×). Chưa làm "Nhận 3/5" dưới tên khách: API danh sách đơn chưa trả tỷ lệ nhận (A1 không có); ghi ở Việc phát hiện thêm.
- **QĐ-564-9 (nhóm mặc định):** mở danh sách ở nhóm "Xác nhận" (thay cho nhãn "Mới" cũ) vì nhóm đó gồm mọi đơn chờ nhân viên xử lý.
- **QĐ-564-10 (spec ngoài repo):** spec nằm ở thư mục cha (`docs/crm/specs/…` của repo website), ngoài worktree này nên không sửa được trong commit này; việc "ghi spec 05/10 thuật ngữ, đóng Q08" ghi ở Việc phát hiện thêm cho điều phối viên.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Danh sách đơn trả `cancelReason` của đơn hủy, đơn chưa hủy không có | `TestOrderRead_ListCancelReason` | `go test -race -count=1 -run '^TestOrderRead_ListCancelReason$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi` |
| Nhãn theo Nhanh: Chờ hàng, Đang hoàn; 6 nhóm phủ đúng 17 nhãn; số đếm theo nhóm; chip hủy theo lý do, Đang xác nhận | `labels.test.ts` (4 ca mới) | `cd console && npx vitest run src/screens/don/labels.test.ts` | 9 passed |
| HV5 sáu nhóm + số từ countOrders, nhãn con, số đỏ | `OrderList.test.tsx` "6 nhóm…", "bấm nhóm Hủy…" | `npx vitest run src/screens/don` | 102 passed (cả thư mục) |
| HV14 chọn nhiều: Xác nhận gửi version đã đọc, khóa khác nhau, báo đơn lỗi theo mã + lý do; Giao cho; khóa khi thiếu quyền | `OrderList.test.tsx` mô tả "chọn nhiều đơn (HV14)" (3 ca) | như trên | passed |
| HV15 khung bên, "Mở trang đầy đủ", menu ⋯ | `OrderList.test.tsx` "khung chi tiết bên phải (HV15)" (2 ca) | như trên | passed |
| HV16 Hủy/Chờ khách vào "Thêm", một nút chính, Steps | `OrderDetail.test.tsx` (4 ca sửa + 3 ca "các bước và chip") | như trên | passed |
| DataTable.rowClass | `DataTable.test.tsx` "rowClass" | `npx vitest run src/ui/DataTable.test.tsx` | 16 passed |
| Yêu cầu về đơn, Lên đơn không hỏng sau chuyển ui | `order-requests` 39, `len-don` 291 ca | `npx vitest run src/screens/order-requests src/screens/len-don` | 39 passed; 291 passed |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint src/screens/don src/screens/order-requests src/screens/len-don src/ui` | không lỗi |
| Tệp đã chuyển ra khỏi danh sách ngoại lệ lint | eslint không còn `<table>`, `<dialog>`, `btn` viết tay | như trên (16 tệp bỏ khỏi `eslint-legacy-ui.json`) | không lỗi |

## Test bị xóa hoặc tắt

(không có). Sau ci-task lần 1: tách `orderPageItemOut` (gocognit), hàm `staffOptions`, `pickedOf` (jscpd), và `ReturnReceiptPage.test.tsx` tìm `role=alert` thay `.box-err` vì thẻ Nhận hàng hoàn dùng `Notice`; toàn bộ vitest console 2401 ca qua. Test sửa kỳ vọng vì hành vi đã chốt đổi: danh sách đơn (nhãn → nhóm, Tổng/COD → Thu khách, bấm dòng → khung bên), chi tiết đơn (Xác nhận không song song với Duyệt, Hủy/Chờ khách vào "Thêm"), yêu cầu (nút nhãn → thẻ `tab`, chữ thanh "Tải thêm", ô trống), định dạng tiền `₫` → `đ` ở ô dùng `Money`.

## Khác kế hoạch

Task không nằm trong tệp PLAN; theo brief rà UI 29/11 (xem đầu tệp). Không có migration.

## E2E viết sẵn, chưa chạy

(không có: CRM nội bộ, chủ shop không chạy Playwright/console-e2e; kiểm bằng vitest + tsc + eslint)

## Việc phát hiện thêm

- Spec `10-thuat-ngu`/`05` (tên nhãn đơn theo Nhanh) và đóng Q08 trong `09-cau-hoi-mo.md` (ngưỡng 10%, người duyệt Chủ + Quản lý): ở repo cha, điều phối viên ghi.
- M3: đổi "Đang chuyển hoàn" → "Đang hoàn" ở vận đơn (`shipping/shipmentRules.ts`), cài đặt hãng (`carrierRules.ts`), `returns/CorrectionDialog.tsx`; thêm lý do "HVC hủy" cùng N3; "In phiếu" hàng loạt.
- A1 (API): danh sách đơn chưa trả tỷ lệ nhận/hoàn của khách ("Nhận 3/5", "Hay hoàn" dưới tên khách ở mockup).
- Chi tiết đơn: dòng sản phẩm chưa có ảnh (`OrderItem` không có ảnh; cần thêm `thumbnail` vào `getOrder`).
- `ShippingPanel`, `PaymentsBox`, `OrderRefundsCard` (M3, M6) vẫn legacy trong trang chi tiết đơn.

## Reviewer

Kết luận: ĐẠT (reviewer, 29/11, sau ci-task xanh từ xa trên github, run 46258719673). Không có phát hiện phải sửa. Reviewer ghi chú: chỉ đọc kỹ phần máy chủ, OrderList, labels, orderActions; các màn còn lại đối chiếu diff stat. HV14 khóa chống trùng riêng theo từng đơn (body có id đơn).

## Gộp vào main

Gộp `task-564` vào `main` (29/11, phiên gộp tuần tự). Xung đột 3 tệp, mã sinh và `openapi.yaml` tự gộp được:

- `console/eslint-legacy-ui.json`: main đã bỏ `cod/*`, `khach/*`, `ma-giam-gia/*`, `ops-lists/{AgedHolds,Callbacks,Review,Stuck}Page` (Task 574, 573…), nhánh bỏ `don/*`, `len-don/*`, `order-requests/*`. Giữ phần bỏ của cả hai bên (không còn tệp nào trong hai khối xung đột).
- `console/src/ui/DataTable.tsx`: thẻ `<tr>` giữ cả `style` chiều cao dòng ảo của main (Task 574) và `rowClass` của nhánh.
- `console/src/ui/ui.css`: giữ cả `.ui-dt-pad td` (main) và `.ui-dt-flash td` (nhánh).
- `make gen` sau khi gộp: không chênh với mã sinh tự gộp.

Bằng chứng trên máy: `go build ./...`, `go vet ./internal/httpapi/... ./cmd/crm/...` không lỗi; `npx tsc --noEmit` không lỗi.

Merge-test lần 1 (`integrate-main-564`, run 46283947880, github): 6 phần test xanh (gói `internal/httpapi`, `internal/queries`, `cmd/crm`, `tests/arch`, -race cho hai gói đầu); cổng tĩnh ĐỎ ở jscpd: 1 đoạn trùng mới chỉ có sau khi gộp — ô "Sản phẩm" của `don/OrderDetail.tsx` (nhánh) giống `web-campaigns/CampaignEditor.tsx` (main) 6 dòng. Giữ riêng (hai module, khác lý do thay đổi, thứ tự mã/tên khác nhau); sửa bằng cách tách ô của OrderDetail thành hàm `ItemName` (không đổi hành vi). Kiểm trên máy: `npx tsc --noEmit`, `npx eslint src/screens/don/OrderDetail.tsx`, `npx vitest run src/screens/don/OrderDetail.test.tsx` 33 qua. Merge-test lần 2 chỉ cổng tĩnh (`integrate-main-564b`, tệp gói rỗng vì Go không đổi so với lần 1): xem dưới.

Merge-test lần 2: `MERGE-TEST XANH (github)`, run 46286140324, static success 15 phút 57 giây. Không có test chập chờn.

### Reviewer (gộp)

Kết luận: ĐẠT (reviewer, 29–30/11, hai lượt: giải xung đột, rồi sau khi tách `ItemName`). Không có phát hiện phải sửa.
