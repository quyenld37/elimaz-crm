# CTV, chống gian lận (việc 11): plan kỹ thuật

> **Cho phiên code:** mỗi "PR" là một nhánh và một pull request, làm lần lượt. Đọc trước `luat-chung-3-module.md`,
> `docs/plan/ctv.md` việc 11. Tên hàm lấy từ `main` ngày 27/12; khác thì theo mã. Khác plan thì dừng, báo điều phối.

**Hiện tại (đọc mã 27/12, chưa chạy):** `attribute` gọi `fraudCheck` đúng một lần lúc ghi nhận. Sửa đơn sau đó chỉ chạy `syncOrder`. So địa chỉ đọc sổ địa chỉ khách, mà đơn web không ghi vào sổ đó. Đơn đổi của đơn `held` thành `ok`. `SetOrderAttribution` ghi thẳng `ok`. `Adjust` cộng ngay.

## Chọn hướng

| Chỗ | Chọn | Không chọn, vì sao |
|---|---|---|
| Xét đơn | Một hàm `judge`, mọi mốc đều gọi | Vá từng đường: đường mới lại sót |
| Việc cần hai người | Một bảng đề nghị dùng chung; duyệt xong mới ghi vào ghi nhận, sổ | Ghi trước rồi gắn cờ chờ: đổi CTV mà bị từ chối thì CTV cũ đã mất đơn |
| Tìm trùng CCCD, tài khoản | Lọc theo 4 số cuối đang có, giải mã vài dòng rồi so trong bộ nhớ | Cột hash: thêm khóa bí mật và việc xoay khóa, chưa cần ở cỡ vài trăm CTV |
| Phiếu hoàn tiền muộn | Chỉ Chủ shop lập được | Thêm luồng xin duyệt ở module đơn: nặng, việc rất hiếm |

## Thứ tự

| PR | Việc | Model | Cổng |
|---|---|---|---|
| CTV-7 | Hàm xét đơn, mốc, xét lại, đơn đổi | Opus | Không |
| CTV-8 | Đề nghị và người thứ hai, quyền | Opus | CTV-7 |
| CTV-9 | CCCD, phiếu hoàn muộn, số ở kỳ chi, chữ ở sổ | Opus | Không; riêng số ở kỳ chi chờ CTV-7. Chạy song song CTV-7 (đổi 28/12) |
| Màn 10 | Sửa màn theo việc 11 (nhánh `feat/ctv-man-hinh-2512`) | Opus | Hợp đồng API của CTV-7, 8, 9 |

Số migration: lấy số kế tiếp sau khi `git fetch`, rà mọi nhánh trên `origin` (27/12 đã dùng tới 0852). Mỗi PR: test thất bại trước → sửa → `make gen` → `go build ./...`, `go vet` → `reviewer` ĐẠT → pull request → CI xanh.

---

## PR CTV-7. Một hàm xét đơn, chạy lại ở mọi mốc

**Tệp:** migration mới; `queries/affiliate/orders.sql`; `internal/modules/affiliate/{orders,settings}.go`, tạo `judge.go`, `judge_test.go`; `internal/httpapi/{handlers_affiliate,handlers_web_affiliate}.go`; `openapi/openapi.yaml`.

**Dữ liệu**
- View mới `ord.order_ship_addresses_v` (`order_id`, tỉnh, xã, dòng địa chỉ), `security_invoker`. Không thêm địa chỉ vào `ord.orders_v` để các nơi đang đọc view đó không nhận thêm dữ liệu cá nhân. Khai ở danh sách của `tests/arch/sqlusage_test.go` và `docs/views.md`.
- `AddressKey` đang ở `fulfillment`, module `affiliate` không được nhập gói đó: chuyển hàm sang `internal/platform/textnorm`, `fulfillment` gọi lại, kết quả không đổi.
- `affiliate_attributions` thêm `judged_key` (băm của khách gốc, SĐT, khóa địa chỉ) và `judged_amount`, ghi lúc người bấm Cho tính. Không vào log, audit hay API.
- `review_reason` thêm `buyer_is_affiliate`, `buyer_total`. Giữ các giá trị cũ cho dòng cũ.
- `Settings` thêm `buyerHoldAmount` (mặc định 3.000.000; 100.000 đến 1.000.000.000) và `buyerHoldDays` (30; 1 đến 90), có trong `AuditFields`. API yêu cầu gửi lên: trường mới **không bắt buộc**, không gửi thì giữ giá trị đang lưu. `burstThreshold` vẫn trả ở API để không phá hợp đồng, máy không dùng nữa.

**`judge`** trả `ok`, `held` hoặc `rejected` kèm lý do, theo thứ tự:
1. Người bán không tham gia → `rejected`, như cũ. `proxyOrders` tắt mà CTV đặt hộ → `rejected`, như cũ.
2. SĐT nhận, SĐT khách hoặc khách gốc trùng CTV của đơn → `self_purchase`. Trùng CTV khác đang hoạt động hoặc tạm dừng, `approved_at` ≤ lúc đặt đơn, chưa xóa → `buyer_is_affiliate`. Khách gốc của CTV tìm theo SĐT **lúc xét**, không chỉ dựa `affiliates.customer_id` (cột này chỉ gắn lúc đăng ký).
3. Tổng của người nhận ≥ mốc → `buyer_total`.

**Cách cộng tổng**
- Các đơn ghi nhận cho cùng CTV, đặt trong `buyerHoldDays` ngày tính tới lúc đặt của đơn đang xét, gồm đơn đó; hai đơn cùng lúc xếp theo mã đơn. Khớp khi cùng SĐT nhận **hoặc** cùng khóa địa chỉ với đơn đang xét. Khóa rỗng, SĐT rỗng thì không khớp.
- Tiền hàng sau mọi giảm giá, không gồm phí giao, trừ hàng khách đã trả. Không cộng đơn hủy, hoàn hết, đơn trả hàng, đơn đã xóa, đơn `rejected`. Đơn đang giữ vẫn cộng.
- Đơn đổi cộng theo giá trị của nó, đơn gốc trừ món đã trả: đổi 100.000đ lấy 5.000.000đ không lách được mốc.

**Khi nào xét:** lúc ghi nhận; mọi sự kiện đơn; và một lượt trong `ApproveDue` trước khi duyệt, kể cả đơn đang giữ.

| Đang là | Kết quả xét lại |
|---|---|
| Có khoản đã duyệt hoặc đã trả | Máy không đổi. Chỉ trả hàng, hủy hoặc người mới đổi được |
| Máy để `ok` | Nhận kết quả mới |
| Máy giữ, nay hết dấu hiệu (đơn trước bị trả, mốc được nới) | Tự về `ok` |
| Máy loại vì luật 1, nay SĐT đã đổi | Không tự về `ok`: chuyển `held`, để người xem. Nếu không, chỉ cần nhờ đổi SĐT là thoát |
| Người đã Cho tính | Giữ quyết định, trừ khi `judged_key` đổi hoặc tổng lớn hơn `judged_amount`: xét lại |
| Người đã Không tính | Không đổi |

**Đơn đổi:** kết quả là cái nặng hơn giữa đơn gốc và lần xét của chính nó. Đơn gốc bị từ chối sau thì đơn đổi theo, kể cả đổi nhiều lần. Đơn đổi bị giữ **chỉ vì** đơn gốc thì xử lý ở đơn gốc; bấm ở đơn đổi → `ErrInvalidTransition`. Gốc `rejected` lúc tạo: không ghi nhận, như cũ.

**Khóa:** thứ tự là khóa đơn, rồi CTV. `ApproveDue` đang khóa CTV trước, nên lượt xét lại phải chạy **trước**: lấy hết đơn đến hạn, khóa đơn theo thứ tự mã, xét, rồi mới tới vòng duyệt. Chỉ duyệt đơn đã xét trong lượt này. Một lượt có trần số đơn, phần còn lại để lượt sau; đơn đang giữ không được chiếm hết trần làm đơn sạch không tới lượt.

**Trang CTV:** `reason` rỗng khi `held`; khi `not_counted` trả một mã chung. Đang trả thẳng `review_reason`.

- [ ] **Test luật 1:** `TestJudge_OwnPhone`, `TestJudge_OwnCustomerLinkedLater` (CTV chưa có hồ sơ khách lúc đăng ký), `TestJudge_OtherAffiliate` (đang hoạt động, tạm dừng), `TestJudge_BuyerBecameAffiliateLater` (vẫn tính), `TestJudge_MotherSameAddress` (tính).
- [ ] **Test luật 2:** `TestJudge_FiftyOrders` (50 đơn 879.000đ, SĐT khác, cùng địa chỉ: 3 `ok`, 47 `held`, hoa hồng được duyệt đúng 263.700đ), `TestJudge_Threshold` (2.999.999đ → tính; 3.000.000đ → giữ), `TestJudge_WindowEdge` (ngày 30, ngày 31), `TestJudge_AddressSpelling`, `TestJudge_MissingWard`, `TestJudge_ReturnedNotCounted`, `TestJudge_TwoAffiliatesSeparate`, `TestJudge_SettingsChange`.
- [ ] **Test luật 4:** `TestRejudge_PhoneEdited`, `TestRejudge_AddressEdited`, `TestRejudge_BeforeApprove` (sự kiện chưa chạy), `TestRejudge_ReleasedStays`, `TestRejudge_ReleasedThenEdited`, `TestRejudge_AutoClears`, `TestRejudge_PhoneChangeCannotClear`, `TestRejudge_PaidUntouched`, `TestExchange_HeldFollows`, `TestExchange_RejectCascades`, `TestExchange_BiggerItem`, `TestApproveDue_HeldDoNotStarve`, `TestApproveDue_ConcurrentOrderEvent` (không kẹt khóa, không duyệt nhầm).
- [ ] **Test trang CTV:** `TestPortal_HeldHidesReason`. Test cũ của `same_address`, `burst` sửa theo luật mới, ghi trong mô tả pull request.
- [ ] Mỗi test tiền kiểm cả `GetBalances` lẫn tổng dòng sổ.

## PR CTV-8. Đề nghị và người thứ hai

**Tệp:** migration mới; tạo `queries/affiliate/requests.sql`, `internal/modules/affiliate/requests.go`, `requests_test.go`; sửa `orders.go`, `ledger.go`, `profiles.go`, `internal/modules/identity/{permissions,roles}.go`, `docs/quyen.md`, handler, `openapi/openapi.yaml`.

- Bảng `affiliate.change_requests`: loại (`attribution`, `adjustment`), CTV, đơn, số tiền, lý do, version của ghi nhận lúc đề nghị, người đề nghị, trạng thái (`open`, `approved`, `rejected`, `cancelled`), người quyết, lúc quyết, version. RLS như bảng khác. Một đơn tối đa một đề nghị mở.
- `SetOrderAttribution` có CTV và `Adjust` số dương: tạo đề nghị, **không** đụng ghi nhận hay sổ. Bỏ CTV, `Adjust` số âm: như cũ.
- Duyệt: người quyết khác người đề nghị, không thì `ErrSelfApproval`. Lúc duyệt kiểm lại từ đầu: CTV còn hoạt động, ghi nhận chưa đổi, quyền `override` khi đơn đã giao, luật 1. Dính luật 1 thì không duyệt được, kể cả Chủ shop. Vượt mốc luật 2 thì báo cho người duyệt; duyệt là đã xem, ghi `judged_key`, `judged_amount`.
- Số dư chỉ cộng một lần: `idempotency_key` của bút toán là mã đề nghị.
- Khi đơn đang có đề nghị đổi CTV: hoa hồng của CTV hiện tại chờ, chưa duyệt.
- **Chủ shop** (`RoleKeyOwner`) đề nghị thì có hiệu lực ngay, vẫn lưu đề nghị đã duyệt và audit.
- Hồ sơ nhận tiền thêm `entered_by`. `VerifyProfile` từ chối khi người duyệt là người nhập, trừ Chủ shop. CTV tự nhập trên web thì rỗng, ai có quyền cũng duyệt được.
- Quyền mới `affiliate.attribution.release`: Cho tính, duyệt đề nghị gắn CTV. Duyệt cộng số dư cần `affiliate.payout.approve`. `affiliate.attribution.manage` còn đề nghị và bấm Không tính. Mặc định không nhóm nào có quyền mới, chỉ Chủ shop; Chủ shop tự giao.
- Kỳ chi giữ nguyên luật hai người, kể cả với Chủ shop.
- API: `listAffiliateChangeRequests`, `decideAffiliateChangeRequest`, `cancelAffiliateChangeRequest`. Kết quả hai API đang có phải cho biết đã làm ngay hay đang chờ mà không phá hợp đồng (`apicheck`); không làm được thì thêm API mới, dừng API cũ.
- Audit mỗi lần tạo, duyệt, từ chối, hủy; lý do chỉ ở bảng, không vào audit.

- [ ] **Test:** `TestRequest_AttributionNoMoneyUntilApproved`, `TestRequest_SelfApproval`, `TestRequest_OwnerImmediate`, `TestRequest_RejectKeepsOldAffiliate`, `TestRequest_PendingBlocksApprove`, `TestRequest_AffiliateSuspended`, `TestRequest_AttributionChangedMeanwhile`, `TestRequest_AffiliateBuyerRefused`, `TestRequest_AdjustOnce` (duyệt hai lần song song: cộng một lần), `TestRequest_NegativeAdjustImmediate`, `TestRequest_OneOpenPerOrder`, `TestVerifyProfile_EnteredBySelf`, `TestVerifyProfile_EnteredByAffiliate`, `TestRelease_NeedsPermission`.

## PR CTV-9. CCCD, phiếu hoàn muộn, số ở kỳ chi, chữ ở sổ

**Tệp:** `internal/modules/affiliate/{profiles,payouts,ledger}.go`, `queries/affiliate/*.sql`, `internal/httpapi/{handlers_affiliate,handlers_affiliate_money,handlers_order_returns,errors}.go`, `openapi/openapi.yaml`.

- `VerifyProfile` so CCCD với hồ sơ khác cùng 4 số cuối, có khóa tư vấn theo shop để hai lần duyệt song song không cùng lọt. Trùng với CTV chờ duyệt, hoạt động, tạm dừng → `ErrDuplicateIdentity` kèm mã CTV. Trùng với CTV đã đóng còn nợ → cũng chặn, báo số nợ. Trùng với CTV đã xóa, từ chối, hoặc đã đóng và hết nợ → cho qua. Số giải mã không ra log, audit, lỗi hay API.
- Trùng ngân hàng và số tài khoản: trả cảnh báo kèm mã CTV, không chặn.
- `CreateReturn` ở tầng HTTP: đơn có hoa hồng **đã trả**, người gọi không phải Chủ shop → 409 `affiliate_commission_paid` kèm số tiền. Áp cho `customer_return`, và cho `exchange` khi shop phải hoàn tiền chênh. Đổi ngang hoặc khách bù thêm thì không chặn. Module `order` không nhập `affiliate`. Phiếu hoàn của hãng không chặn, sổ tự trừ như cũ.
- Khoản mỗi CTV trong kỳ chi thêm `orderCount`, `recipientCount`, `staffAssignedCount`, `releasedCount`, tính từ các đơn có dòng sổ trong khoản. Người nhận gộp theo SĐT hoặc địa chỉ.
- Sổ trả thêm `reasonCode` lấy từ lý do hủy, để màn phân biệt "Hoàn hàng" với "Không tính". Không đổi bút toán cũ.

- [ ] **Test:** `TestVerifyProfile_DuplicateID` (từng trạng thái CTV), `TestVerifyProfile_DuplicateIDConcurrent`, `TestVerifyProfile_ClosedWithDebt`, `TestVerifyProfile_SharedBankWarns`, `TestCreateReturn_CommissionPaid` (nhân viên 409; Chủ shop được; chưa trả thì được), `TestCreateReturn_ExchangeRefundsDifference`, `TestCreateReturn_EvenExchange`, `TestPayout_ReviewCounts` (40 đơn, 3 người nhận), `TestLedger_ReasonCode`.

## Màn 10. Sửa màn

Cần xem, hồ sơ CTV, Kỳ chi, Cài đặt CTV, hộp lập phiếu trả của module Đơn. Nội dung ở `docs/plan/ctv.md` việc 11; hình theo `DESIGN.md`. Dữ liệu giả đủ các ca trong bảng ví dụ. Điều khoản mẫu thêm: CTV mua không được hoa hồng, kể cả qua mã CTV khác; đơn có thể bị giữ để kiểm tra; mỗi CCCD một tài khoản CTV.

- [ ] Từng ca ở bảng ví dụ bấm được bằng dữ liệu giả, xem ở 1512, 768, 375. tsc, eslint, vitest đạt.

## Chỗ dễ sai, người soát xem kỹ

1. Kẹt khóa giữa sự kiện đơn và lượt duyệt (CTV-7).
2. Đơn người đã Cho tính bị máy giữ lại mãi, hoặc ngược lại sửa đơn sau khi Cho tính mà không xét lại (CTV-7).
3. Duyệt đề nghị hai lần cộng tiền hai lần (CTV-8).
4. Còn đường nào cộng tiền cho CTV mà không qua `judge` hay đề nghị: `grep` mọi chỗ gọi `post(` và ghi `ReviewOK`, liệt kê trong mô tả pull request (cả ba PR).
5. Địa chỉ, SĐT, CCCD lọt vào log, audit, thông điệp lỗi (cả ba PR).
