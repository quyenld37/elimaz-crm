# Task 282 — Module CTV (affiliate): máy chủ, API, màn hình

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-p2-affiliate.md` (Task 281–306 gộp một nhánh, chủ shop duyệt 16/12/2026: làm trọn, tự thiết kế màn hình, test đủ ca, gộp main sau). Loại việc: lớn, vùng rủi ro (tiền, migration, openapi). Chỗ chỉnh so với kế hoạch: `docs/p2a/doi-chieu.md`.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: `identity.Permissions` (+11 quyền), `identity.DefaultRoles` (+ vai trò `affiliate_manager`, manager bớt 6 quyền tiền), `identity.ServiceKeyPermissions` (+2). Gói mới `internal/modules/affiliate` (+ `internal/calc`), không module nào nhập nó; `cmd/crm` nối Background, lệnh cảnh báo, dọn lượt bấm.
- Gói phụ thuộc ngược: `internal/httpapi` (handlers_affiliate*.go, handlers_web_affiliate.go, errors_affiliate.go), `cmd/crm`.
- Operation OpenAPI: 60 operation mới (đếm `operationId` thêm vào) (`/api/v1/affiliates*`, `affiliate-*`, `/api/v1/web/affiliate/*`; Task 711 thêm `exportAffiliateCommissions` và các trường số cho màn); không sửa operation cũ (oasdiff chỉ thêm); 25 mã lỗi mới trong x-error-codes (Task 711: `default_rule_needed`; sửa sau review: `profile_unverified`).
- Màn hình: bộ màn mới `console/src/screens/ctv/` (tuyến /ctv, /ctv/:id, /ctv/quy-tac, /ctv/cai-dat, /ctv/so, /ctv/ky-chi, /ctv/bao-cao), mục menu CTV.
- Migration `0800_affiliate.sql` (pha mở rộng: schema affiliate 16 bảng, trigger sổ hai vế; `ord.orders_v` nối cột `referral_ref` vào cuối); `queries/affiliate/*.sql` (sqlc); ADR-46 nhóm 12 chèn bảng; `docs/views.md` dòng orders_v; `tests/arch/sqlusage_test.go` ngoại lệ chỉ đọc view của affiliate.
- Test chạy: `./internal/modules/affiliate/...` (calc thuần + trọn luồng PostgreSQL, Task 711: `TestFlow_ScreenNumbers`), `./cmd/crm` (lịch nền CTV), `./internal/httpapi/...` (API nhân viên, web), `./tests/arch/...`, console vitest; từ xa trên GitHub.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md`: dùng lại `settings.Get/Put` (cài đặt), `fieldcrypt` (mã hóa hồ sơ), `xlsx.Write` (bảng chuyển khoản), `textnorm.Fold` (mã từ tên, so tên chủ tài khoản), `customer.NormalizePhone` ở lớp HTTP, `commands.CommandKind` + `observability.Alerter` (cảnh báo), `schedules`/`queue` qua `background.Parts`, `identity.RecordAudit`, `httpapi.refusableWrite/catalogRead`.
- Viết mới: sổ hoa hồng (`post`) vì sổ COD của cash gắn vận đơn, khác ngăn và khóa; máy trạng thái `calc.Advance` hội tụ theo trạng thái đơn (một đường cho mọi sự kiện order.*) thay vì mỗi sự kiện một hàm như kế hoạch.
- Dò trùng (jscpd, 16/12): gộp trong module các đoạn lặp thật — `lockRun` (khóa kỳ + điều kiện trạng thái), `lockApprovedPayout` (đã trả / chuyển lỗi), `lockAny`; ở httpapi `cutPage` (cắt trang theo con trỏ), `affiliateAction` + `affiliateDo` (ghi + audit), `putProfile`, `webAffiliateRead/Write` (CTV của tài khoản web). Cảnh báo CTV dùng lại `alertjobs.Notify` của platform (bỏ bản chép của cash). Test trọn luồng không chép helper của `customer/stats_test` nữa. QA: `console/qa/fakeBrowser.ts` dùng chung cho check-ui và mockup-shot.
- Task 711 (gộp vào đây vì cùng module, cùng tệp): số cho màn CTV theo mockup ux-ctv — dùng lại câu cũ (`ListAffiliates`, `ListRuns`, `RunPayouts`, `ListRules`, `ReportByAffiliate`, `ReportByDay`) thêm cột; câu mới chỉ cho ô tóm tắt (`AffiliateListSummary`, `CommissionSummary`, `PaidSince`, `ReportFunnel`); tên người lập/duyệt đọc qua view công bố `identity.users_v`; xuất Excel sổ dùng `ListCommissions` + `xlsx.Write`.

## Soát thiết kế

- Ranh giới: module chỉ nghe sự kiện order.*, đọc đơn/khách/COD qua view công bố (ngoại lệ ghi ở sqlusage_test), không nhập gói module nào; tắt chương trình thì bán hàng không đổi; không khóa ngoại sang schema khác.
- Tiền: int64 đồng, `calc.MulDivRound` 128 bit có kiểm tràn; sổ hai vế, database kiểm tổng lúc commit, chỉ `post` ghi sổ; mọi khóa chống trùng bút toán suy từ dữ liệu (`<loại>:<hoa hồng>:<seq|k>`), sự kiện lặp không sinh bút toán (test thuần và test trọn luồng).
- Đồng thời: khóa tư vấn theo đơn (`LockOrder`) trước mọi khóa dòng; khóa dòng `affiliates` (id tăng dần) trước ghi nhận/hoa hồng/kỳ chi theo ADR-46 nhóm 12; `SaveCommission` có điều kiện trạng thái và số đã đảo cũ; duyệt/kích hoạt CTV lấy khóa tư vấn tenant để đếm giới hạn pilot đúng.
- Chạy lại được: mọi hàm nhận `now`, gán lại kết quả mỗi lần; `OnOrderEvent` hội tụ (gọi lại cùng trạng thái không đổi gì).
- Dữ liệu cá nhân: SĐT, email không vào audit/log (AuditFields chỉ mã, nhóm, trạng thái); số định danh, mã số thuế, số tài khoản mã hóa AAD theo dòng, chỉ `Reveal` (no-replay, audit) trả đầy đủ; website chỉ nhận mã CTV, 4 số cuối.
- Không đa cấp: không cột người giới thiệu CTV, không phí.

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

- Loại: M, nhưng chủ shop 16/12 cho tự thiết kế không cần mockup duyệt trước ("làm cho đẹp, nổi bật, đơn giản, dễ sử dụng, không cần theo DESIGN.md"); màn mới hoàn toàn, chỉ dùng `ui/`.
- Việc chính: nhân viên vào CTV để duyệt CTV, xem hoa hồng/đơn tạm giữ, lập và trả kỳ chi.
- Bớt: một nút chính mỗi màn; lý do chặn hiện bằng lời thay mã; nút tắt kèm lý do, không ẩn.
- Ảnh trước/sau: màn mới, chụp sau (chờ chủ shop xem trên dev).
- check-ui: chưa chạy (không có database local; chạy khi có bản thử).
- impeccable: chưa chạy, chủ shop xem thẳng.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Hoa hồng, đảo lũy kế không lệch đồng, chọn quy tắc 4 tầng, thuế [CT05, CT09] | `calc.TestCommission`, `TestCumulativeReversal(_Property)`, `TestPickRule`, `TestTaxAndCarry` | `go test ./internal/modules/affiliate/internal/calc/ -rapid.checks=20000` | ok |
| Vòng đời một dòng: giao, trả từng phần, đảo giao, giao lại, hủy, đã trả rồi hoàn; sự kiện lặp không sinh bút toán; sổ cân [CT02, CT05–CT08, TD10] | `calc.TestAdvance_*` (gồm thuộc tính 20.000 chuỗi) | như trên | ok |
| [CT01–CT04, CT07, CT10] Link → đơn → dự kiến 26.400 → giao → chờ duyệt → trả 1 chiếc đảo 9.600 → duyệt đúng hạn → kỳ thử dồn dưới ngưỡng → kỳ thật bị chặn (thiếu hồ sơ, thuế) → hồ sơ mã hóa, xem đầy đủ → xác nhận thuế → tự duyệt bị chặn → duyệt → xuất Excel → ghi đã trả → hoàn sau khi trả → thu hồi, kỳ sau dồn số âm; đối soát khớp ở mỗi mốc | `affiliate.TestFlow_LinkOrderDeliverReturnApprovePay` | GitHub run 49713558961 (XANH) | ok |
| Mã nhập thắng link; đơn hủy → hoa hồng hủy; tự mua bị loại; lượt bấm bịa không ghi nhận; tắt chương trình khoản đã hứa vẫn đi [CT08, QĐ35] | `TestFlow_CancelReturnBeforeDelivery_SelfPurchase_Idempotent` | như trên | ok |
| Hãng đảo "đã giao" → về dự kiến, sổ về 0 [TD10] | `TestFlow_DeliveryReversedThenRedelivered` | như trên | ok |
| Giới hạn giai đoạn thử; ghi chú xác thực không chứa số giấy tờ; quy tắc không hồi tố [CT09, CT10] | `TestFlow_PilotCapAndRules` | như trên | ok |
| API nhân viên: quyền theo vai trò, mở chương trình đòi điều kiện, duyệt CTV, hồ sơ che, xem đầy đủ no-replay có audit, SĐT không vào audit | `httpapi.TestAffiliateAPI_StaffFlow`, `TestDomainErrorSnapshot*` | như trên | ok |
| API website: khóa thiếu quyền 403, đăng ký, 404 not_affiliate, tra mã, lượt bấm gửi lại không trùng, link chặn mở, đơn rỗng | `web.TestWebAffiliate_Portal` | như trên | ok |
| Quyền, vai trò mẫu, nhãn quyền, tài liệu quyền khớp mã; thứ tự khóa; view; SQL chỉ đọc view công bố; ADR-29 unique có seller_id | `identity.Test*`, `tests/arch` | như trên | ok |
| Sửa hồ sơ nhận tiền sau khi lập kỳ: duyệt kỳ bị chặn; sửa sau khi kỳ đã duyệt: xuất bảng chuyển khoản bị chặn; duyệt lại hồ sơ thì đi tiếp (sửa sau review) | `TestFlow_LinkOrderDeliverReturnApprovePay` (đoạn `changeAccount` → `ErrProfileUnverified`) | `scripts/agent/ci-task.sh` (GitHub) | GitHub run 49796436615 (XANH) |
| [Task 711] Ô số danh sách (chờ chi, đủ ngưỡng, CTV có đơn 30 ngày, doanh thu tháng này/trước), dòng CTV (đơn, doanh thu 30 ngày, ngoài 30 ngày = 0), ô số sổ theo giai đoạn, đơn đi tới đâu, báo cáo có hoa hồng theo ngày, số đơn đã áp quy tắc, đã chi trong năm, Excel sổ (tiêu đề, dòng, lọc rỗng), chặn ngừng quy tắc mặc định khi đang thử | `affiliate.TestFlow_ScreenNumbers` | như trên | ok |
| [Task 711] API: trang đầu danh sách có `summary`, dòng có `ordersRecent`/`deliveredRecent`; `GET /affiliate-commissions/export` trả tệp `so-hoa-hong-*.xlsx` | `httpapi.TestAffiliateAPI_StaffFlow` | như trên | ok |
| Hộp thao tác CTV gặp lỗi mạng: hiện lỗi, không kẹt "đang lưu" (sửa sau review) | `console/src/screens/ctv/ActionDialog.test.tsx` | `npx vitest run src/screens/ctv` | ok |
| Kỳ đã có khoản đã trả: nút Hủy kỳ tắt kèm lý do, khớp `CancelRun` từ chối (sửa sau review 16/12) | `PayoutRuns.test.tsx` "kỳ đã có khoản đã trả" | `npx vitest run src/screens/ctv` | ok (19 test) |
| Màn CRM /ctv: danh sách 0/nhiều, nút Duyệt tắt khi chưa xác thực, xem đầy đủ không lưu trong DOM, kỳ thử không có Ghi đã trả | `console/src/screens/ctv/*.test.tsx` (19 test) | `npx tsc --noEmit && npx eslint . && npx vitest run` | ok (3143 test) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Xem `docs/p2a/doi-chieu.md`.

## Việc phát hiện thêm

- `PortalOrders.approve_after` do sqlc sinh kiểu `interface{}` (max của cột nullable): lớp HTTP ép kiểu; nếu sqlc có cách khai nullable cho biểu thức gộp thì sửa câu SQL.
- Cấu hình WebKit của website dùng cổng 4176 (admin của chủ shop) nên chưa chạy WebKit cho phần web.
- Cài đặt `policy_incomplete` chưa trả danh sách còn thiếu cho màn hình (màn tự tính 4 điều kiện).
- Xuất Excel sổ cắt ở 20.000 dòng mà chưa báo người xuất (sổ hiện còn xa con số này); khi gần tới thì thêm dòng báo cuối tệp.
- Thứ tự khóa trong `ApproveRun`/`CancelRun` (khóa `payouts` trước `affiliates`) và `RefreshRun` (xóa khoản trước khi khóa CTV) khác bảng ADR-46 nhóm 12; không deadlock vì mọi đường chạm `payouts` giữ khóa `payout_runs` trước (reviewer). Nên đổi cho khớp bảng ở task sau.
- Review 16/12 (không bắt buộc): `orders.go` nhánh `violates(err, "commissions_item_key") → continue` không chạy tới được (khóa tư vấn theo đơn); nếu chạy tới thì transaction đã hỏng (25P02) — nên bỏ hoặc đổi `ON CONFLICT DO NOTHING`. Nút Duyệt kỳ vẫn sáng với chính người lập khi bật duyệt hai người (máy chủ chặn `self_approval`, có câu báo). `calc.Advance` không xóa `PaidAt` khi hoa hồng đã trả bị đảo "đã giao" (cột Ngày trả của Excel sổ có thể hiện ngày cũ).

## Reviewer

Kết luận: ĐẠT (agent `reviewer`, model opus, 16/12/2026, hai lượt).

- Lượt 1: CẦN SỬA, một phát hiện: nút "Hủy kỳ" vẫn bấm được khi kỳ đã có khoản đã trả, trong khi `CancelRun` luôn từ chối → đã sửa (`disabledReason` khi `paidCount > 0`, test mới trong `PayoutRuns.test.tsx`). Xác nhận 4 phát hiện của vòng trước đã sửa đúng; số bảng, operation, mã lỗi ở mục Ảnh hưởng khớp mã; mỗi dòng bằng chứng trỏ đúng test. Ba ghi chú không bắt buộc ghi ở "Việc phát hiện thêm".
- Lượt 2: ĐẠT; `paidCount` (`runDetail` đếm khoản `PayoutPaid`) trùng điều kiện từ chối của `CancelRun`; không có thay đổi nào khác.
