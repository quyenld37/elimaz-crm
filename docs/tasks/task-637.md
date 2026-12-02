# Task 637 — UI ux-2911 SV-C: máy chủ lệnh nhỏ

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: chỉ THÊM, không đổi chữ ký cũ, nên không có chỗ tham chiếu cũ nào gãy (LSP findReferences không cần): `promotion.DeleteFlashSale`, `promotion.Writer.DeleteCoupon`, `promotion.CountFlashSales`, `promotion.CountWebCampaigns` (kiểu `FlashSaleCounts`, `WebCampaignCounts`); `customer.Writer.DeleteTag` (khóa `LockTagForUpdate`); `conversation.CountLivePendingSince`; `identity.CountAuditLogs`. Đổi kiểu `live.CommentQuery` (= `conversation.LiveCommentQuery`): thêm trường `Search`, 2 nơi dựng (`handlers_live_claims.go` và test), cả hai đã sửa; `AddTag` thêm nhánh 23503 → `ErrNotFound` (trước đó lỗi trần).
- Gói phụ thuộc ngược: `promotion`, `customer`, `conversation`, `identity` đều chỉ được `internal/httpapi` và `cmd/crm` nhập; `httpapi` là nơi duy nhất thêm handler.
- Operation OpenAPI thêm (oasdiff: chỉ thêm, không phá): `deleteFlashSale`, `deleteCoupon`, `countFlashSales`, `countWebCampaigns`, `deleteCustomerTag`, `countLivePending`, `countAuditLogs`; `listLiveComments` thêm tham số `q` (không bắt buộc).
- Chỗ dùng trên màn hình: chưa có (UI-KM, UI-KH, UI-LK, UI-HT sẽ dùng khi gộp vào ui-2911); `console/src/api` chỉ là mã sinh.
- Câu sqlc và bảng: promotion (`DeleteFlashItemsBySale`, `DeleteFlashSale`, `FlashSaleStatusCounts`, `CouponHasCustomerUses`, `DeleteCoupon`, `WebCampaignStatusCounts`), customer (`DeleteTagLinksByTag`, `DeleteTagRuleByTag`, `DeleteTag`), conversation (`ListSessionComments` thêm `search`, `PendingDraftCountSince`), identity (`CountAuditLogs`). Migration mới (pha mở rộng, chỉ GRANT): `0695_promotion_delete.sql` (DELETE cho `promotion.flash_sales`, `promotion.coupons`), `0696_customer_tag_delete.sql` (DELETE cho `customer.customer_tags`, `customer.customer_tag_rules`). Số kiểm trống ở main, ui-2911 và mọi worktree task-*: không trùng.
- Test sẽ chạy (đúng phần chạm): `TestFlashSaleAPI_DeleteDraft`, `TestCouponAPI_DeleteUnused`, `TestCountsAPI_FlashSales`, `TestCountsAPI_WebCampaigns`, `TestCustomerTagsAPI_Delete`, `TestTagDeleteVsAddConcurrent`, `TestLiveClaimsAPI_SearchComments`, `TestLiveClaimsAPI_CountPending`, `TestAuditLogsAPI_Count` (+ các test cũ cùng gói httpapi/module ở ci-task).

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và tìm theo tên (`Delete*`, `Count*`, `refusableWrite`, `catalogRead`, `likeEscape`): không có hàm chung nào cho xóa nháp, đếm theo trạng thái.
- Dùng lại: `refusableWrite` (204, khóa chống trùng), `h.audit`/`auditEntity`, `lockDraftSale` (khóa dòng đợt nháp), mẫu `CountCoupons`/`CouponCounts` cho hai số đếm mới, `access.VisiblePages` cho phạm vi Page, bộ lọc `AuditFilter` của danh sách cho số đếm nhật ký (một hàm `validate` dùng chung). Viết mới: các hàm xóa (mỗi module một bảng riêng, logic khác nhau, không gộp được); `likeEscape` ở `live` (chỉ một nơi cần thoát mẫu ILIKE).

## Soát thiết kế

5.1–5.12 (khớp kiến trúc): không áp dụng cho bản đồ module mới; mọi truy vấn trong `tenancy.WithTenant`/`WriteTx` qua `catalogRead` và `refusableWrite`; SQL tĩnh ở `queries/**` qua sqlc, không SQL dựng lúc chạy; module không nhập `net/http`; không gọi ra ngoài; tiền không đổi. Quyền: xóa flash `promotion.flash.manage`, xóa mã `promotion.manage`, xóa nhãn khách `customer.tags.manage`, đếm đọc theo quyền đọc của danh sách tương ứng, nhật ký `audit.read`; mỗi ca 403 có test.
6.1 Hai yêu cầu cùng lúc: xóa đợt nháp khóa dòng đợt trước (`lockDraftSale`, ADR-46 nhóm 10) rồi xóa món rồi đợt; xóa mã khóa dòng mã (`CouponByIDForUpdate`) trước khi đọc lượt dùng, câu DELETE có điều kiện `used_count = 0 AND given_at IS NULL`; xóa nhãn: DELETE liên kết → quy tắc → nhãn trong một transaction.
6.2 Khóa ngoại quà sinh nhật trỏ tới mã: 23503 → `ErrCouponLockedAfterUse`. Gắn nhãn song song với xóa nhãn: `DeleteTag` khóa dòng nhãn (`LockTagForUpdate`) trước khi xóa liên kết, quy tắc, nhãn; `AddTag` chen vào thì chờ khóa ngoại rồi nhận 23503 → `ErrNotFound` (không 500, không dòng gắn mồ côi); có test đua `TestTagDeleteVsAddConcurrent` (30 vòng).
6.3 Thứ tự khóa: mã (nhóm 10) trước bảng lượt; nhãn: chỉ chạm bảng nhãn khách, không khóa bảng khác; đợt flash: đợt → món.
6.4 Lỗi tạm: không thêm đường mới ngoài `refusableWrite`/`catalogRead` đã có `db.RetryTx`; hàm xóa không cộng dồn biến ngoài tx.
6.5–6.13 (việc nền, bên ngoài, hết hạn, tiền, idempotency): xóa dùng `IdempotencyKey` của `refusableWrite` (test gửi lại cùng khóa → 204 như cũ, không xóa hai lần); đếm và tìm là đọc, không khóa; không gọi ngoài, không lệnh nền; `q` của comment live không ghi vào log (hợp đồng nêu rõ); audit chỉ tên nhãn, số liên kết, không PII; không đổi tiền.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Xóa đợt flash nháp: 204, món mất, audit 1, đợt đã lên lịch 422, 403/404, trùng khóa | `TestFlashSaleAPI_DeleteDraft` | `go test -race -count=1 -run '^(TestCountsAPI_FlashSales\|TestCountsAPI_WebCampaigns\|TestFlashSaleAPI_DeleteDraft\|TestCouponAPI_DeleteUnused)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 5.235s` |
| Xóa mã chưa dùng; đã dùng 409 `coupon_locked_after_use` | `TestCouponAPI_DeleteUnused` | như trên | như trên |
| Số đếm thẻ lọc flash, chiến dịch (khớp danh sách, 403) | `TestCountsAPI_FlashSales`, `TestCountsAPI_WebCampaigns` | như trên | như trên |
| Xóa nhãn khách (cả liên kết tay, quy tắc, quy tắc tự gắn; nhãn khác nguyên; 403, 404 tenant khác, 404 lần hai) | `TestCustomerTagsAPI_Delete` | `go test -race -count=1 -run '^(TestCustomerTagsAPI_Delete\|TestCustomerTagsAPI\|TestCustomerTagRuleAPI)$' ./internal/httpapi/` | `ok ... 4.502s` |
| Tìm comment live theo tên/chữ, hoa thường, `%` và `_` không là mẫu, kèm lọc SĐT | `TestLiveClaimsAPI_SearchComments` | `go test -race -count=1 -run '^TestLiveClaimsAPI_SearchComments$' ./internal/httpapi/` | `ok ... 8.647s` (cùng lượt với các test mới khác) |
| Số đơn thiếu địa chỉ hôm nay: 2 đơn, mốc sau phiên 0, Page khác 0, thiếu since 400 | `TestLiveClaimsAPI_CountPending` | `go test -race -count=1 -run '^TestLiveClaimsAPI_CountPending$' ./internal/httpapi/` | `ok ... 2.767s` |
| Tổng dòng nhật ký theo bộ lọc, 403, 400, tenant khác 0 | `TestAuditLogsAPI_Count` (+ `TestAuditLogsAPI_List` không đổi) | `go test -race -count=1 -run '^(TestAuditLogsAPI_Count\|TestAuditLogsAPI_List)$' ./internal/httpapi/` | `ok ... 3.053s` |
| Xóa nhãn đua với gắn nhãn: xóa luôn thành công, gắn thành công hay ErrNotFound, không dòng gắn mồ côi | `TestTagDeleteVsAddConcurrent` | `go test -race -count=1 -run '^(TestTagDeleteVsAddConcurrent\|TestTagLinks\|TestTagAddConcurrent)$' ./internal/modules/customer/` | `ok ... 8.592s` |
| Vet các gói chạm | | `go vet ./internal/httpapi/ ./internal/modules/{promotion,customer,conversation,identity}/...` | không lỗi |

E2E viết sẵn, chưa chạy: không có (CRM nội bộ, chủ shop 28/11 bỏ e2e).

## Quyết định thay chủ shop

- QĐ-637-1 Chia công việc: làm trong lượt này 7 mục: xóa flash nháp, xóa mã chưa dùng, số đếm flash + chiến dịch, xóa nhãn khách, tìm comment live, số đơn thiếu địa chỉ hôm nay, tổng dòng nhật ký. Vì sao: mỗi mục cần hợp đồng, câu SQL, test riêng và máy ít RAM; làm đủ 7 mục chắc đúng còn hơn lướt cả 14. Mục còn lại ghi ở "Việc phát hiện thêm" để làm ở đợt tiếp.
- QĐ-637-2 Xóa mã giảm giá: chặn khi `used_count > 0`, đã trao khách (`given_at`), có dòng lượt dùng (kể cả `released`) hay lượt của khách, hay quà sinh nhật đang trỏ tới; mọi trường hợp → 409 `coupon_locked_after_use` (mã lỗi đã có). Phương án khác: xóa mềm (không có cột `deleted_at`, cần migration thu hẹp) — bỏ vì "chưa ai dùng" thì xóa cứng không mất lịch sử.
- QĐ-637-3 Xóa đợt flash: chỉ đợt nháp; đã lên lịch/đang mở/đã đóng → 422 `not_editable` (giữ lịch sử, đúng mockup "xóa đợt nháp").
- QĐ-637-4 Xóa nhãn khách: xóa cả liên kết (tay lẫn theo quy tắc) và quy tắc; không xóa khách; không chặn khi có khách đang gắn (UI hỏi xác nhận bằng số khách; audit có số liên kết). Phương án khác: chặn khi còn gắn — bỏ vì nhân viên phải gỡ từng khách, vô lý với "xóa nhãn".
- QĐ-637-5 Số đơn thiếu địa chỉ: `since` do màn hình truyền (đầu ngày giờ Việt Nam) vì múi giờ shop thuộc client; tính theo Page người gọi được đọc, mỗi đơn một lần.
- QĐ-637-6 Tổng dòng nhật ký là endpoint riêng `/identity/audit-logs/count` chứ không thêm `total` vào trang: tránh đếm mỗi lần lật trang (bảng nhật ký lớn); màn gọi một lần khi đổi bộ lọc.
- QĐ-637-7 (lượt ci-task 1 đỏ cổng tĩnh: gochecknoglobals, gocognit, 4 mã lặp; đã sửa: `likeEscape` thành hàm, tách test tìm comment, gom `auditFilterOf`, `bulkAudit`, `createSale`) Một commit duy nhất thay vì mỗi mục một commit: mọi mục cùng sửa `openapi/openapi.yaml` và mã sinh (`gen/*`, `console/src/api/*`) nên không tách được thành các commit tự build đúng.

## Khác kế hoạch

Một commit (QĐ-637-7) và 7/14 mục (QĐ-637-1).

## Test bị xóa hoặc tắt

(không có)

## Việc phát hiện thêm

Chưa làm trong Task 637 (cần task kế tiếp của SV-C): tìm phiếu hoàn theo mã vận đơn (G11); số đếm thẻ lọc của bảng kê COD, nghĩa vụ hoàn, việc nền "Đã bỏ" (khách và sản phẩm đã có `countCustomers`, `countProducts`); tên người tạo phiếu kho; đường dẫn web của mẫu (cột "Tên mẫu"); tên sản phẩm ở Tệp bị mất; báo email nhân viên trùng khi rời ô; tìm mã vận đơn trong bảng kê; sắp xếp danh sách khách (`sort` của `listCustomers`).

## Reviewer

Kết luận: ĐẠT (lượt 2).
Lượt 1: CẦN SỬA một điểm (xóa nhãn đua với gắn nhãn: 500 vì khóa ngoại) → đã sửa bằng `LockTagForUpdate` + test `TestTagDeleteVsAddConcurrent`. Lượt 2: ĐẠT; khóa chặn đủ hai chiều (gắn trước/xóa trước), không deadlock (không khóa bảng khách), test đua đủ dùng (xác suất, 30 vòng). Lượt 1 đã đối chiếu: xóa mã (khóa dòng mã trước lượt dùng, 23503 quà sinh nhật), xóa đợt flash (ADR-46 nhóm 10), thoát ILIKE của `q`, phạm vi Page của `pending-count`, 403 mỗi lệnh. Tệp reviewer đã đọc: tags.go, tags.sql và mã sinh liên quan (lượt 2); diff đầy đủ các tệp không sinh (lượt 1). Ghi chú không bắt buộc: AddTag nay đổi cả 23503 của khóa ngoại khách thành ErrNotFound (chấp nhận).
