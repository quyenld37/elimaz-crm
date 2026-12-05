# Task 679 — Mã quà: kiểm hết hạn, hết lượt trước số điện thoại gắn mã

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A — lỗi lộ ra khi chạy website với CRM thật (phiên điều phối giao 05/12): mã quà sinh nhật (gắn SĐT) đã dùng hết lượt, website hỏi khi chưa có SĐT → CRM trả `bound_other` trước `exhausted`, website báo sai "mã của người khác" thay vì "Mã ưu đãi đã hết lượt sử dụng". Yêu cầu: kiểm hết hạn, hết lượt TRƯỚC, kiểm SĐT gắn mã SAU, ở cả báo giá lẫn tạo đơn.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không đổi chữ ký. Hành vi `promotion.Evaluate` đổi: thêm lý do `exhausted` (UsedCount ≥ MaxUses) ngay sau `expired`. Chỗ gọi `Evaluate`: `promotion.Redeem` (tạo đơn, sửa đơn giữ mã qua `order/edit.go`), `promotion.Check` (báo giá web `order/webquote.go`, kiểm mã ở form nhân viên `internal/httpapi/handlers_promotion.go`), test `evaluate_test.go`. Hết hạn vốn đã đứng trước `bound_other` (không đổi; thêm test).
- Gói phụ thuộc ngược (go list): `internal/modules/promotion` ← `internal/modules/order`, `internal/httpapi`, và các gói nhập order (vùng rủi ro cao promotion, order → cổng kiểm chạy cả bộ của vùng).
- Operation OpenAPI bị chạm, oasdiff: không (lý do `exhausted` đã có trong hợp đồng).
- Chỗ dùng trên màn hình: không (form nhân viên đã hiện `exhausted`; chỉ đổi lý do nào thắng khi mã vừa hết lượt vừa sai khách/SĐT/kênh/người bán).
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: `internal/modules/promotion`, `internal/modules/order`, `internal/httpapi` (cổng kiểm task, từ xa).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `promotion.rejectReason` (thứ tự lý do), `IncrementUsed` (điều kiện tăng lượt), `Check` (lượt còn lại).
- Dùng lại / viết mới vì: thêm một nhánh vào `rejectReason` có sẵn, cùng điều kiện `used_count < max_uses` của `IncrementUsed`; `Check` bỏ nhánh kiểm hết lượt riêng (nay `Evaluate` làm), vẫn trả `RemainingUses` (0 khi hết lượt, nil khi bị từ chối vì lý do khác) như trước.

## Soát thiết kế

- 5.x: đổi trong module sở hữu (`promotion`), không chạm HTTP; lý do từ chối vẫn là `RejectError`/kết quả của `Check` như cũ.
- Thứ tự trong `Redeem`: lý do khác hết lượt trả ngay; hết lượt chỉ trả sau bước "đơn đã có mã" (`ErrOrderHasCoupon`, lỗi của bên gọi) như trước, vì đơn đang dùng chính mã đó làm mã trông như hết lượt (quy luật `TestRedemption_Invariants`).
- 6.x (đồng thời): `Redeem` đọc dòng mã bằng `CouponByCodeForUpdate` (đã khóa, ADR-46 nhóm 10) nên `UsedCount` là số thật lúc kiểm; lần tăng lượt có điều kiện (`IncrementUsed`, 0 dòng → `exhausted`) vẫn giữ, chống hai đơn cùng lúc. `Check` không khóa, đọc ảnh chụp như trước (có thể khác lúc `Redeem`, đã ghi ở chú thích).
- Tiền: không đổi cách tính giảm; mã hết lượt trước đây cũng bị từ chối (chỉ khác lý do), không mở đường dùng mã quá lượt.
- Đếm lần sai (`coupon_guard.go`: `not_found`, `bound_other` tính một lần sai): mã hết lượt mà sai SĐT nay ra `exhausted`, không còn bị đếm là lần sai — đúng ý (khách không đoán mã người khác; mã có thật và hết lượt).

## Giao diện

Không áp dụng: không chạm `console/src`.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Thứ tự lý do (thuần): hết lượt đứng trước gắn khách, gắn SĐT khi chưa có SĐT, kênh; hết hạn đứng trước hết lượt; còn lượt, không giới hạn lượt thì không chặn | `internal/modules/promotion` `TestEvaluate` (`usageCases`, 6 ca) | `go test ./internal/modules/promotion/ -run TestEvaluate -count=1` (thuần, không database) | trước khi sửa: 3 ca FAIL (`hết lượt đứng trước gắn khách`, `… kênh`, `… gắn SĐT, chưa có SĐT`); sau khi sửa: `ok` |
| Báo giá web: mã gắn SĐT hết lượt, không gửi SĐT / SĐT khác → `exhausted`; mã gắn SĐT hết hạn, không gửi SĐT → `expired`; các ca cũ (gắn SĐT khác → `bound_other`…) không đổi | `internal/modules/order` `TestQuoteWeb_Coupon` (3 ca mới) | cổng kiểm task từ xa (blacksmith, run 47487859768, `-race`) | `REMOTE-TEST XANH`, `CI-TASK XANH` |
| Tạo đơn: mã gắn SĐT hết lượt, SĐT người nhận khác → `exhausted` (không `bound_other`), không có đơn, used_count giữ 1 | `TestCreateCoupon_BoundPhoneExhaustedBeforeBound` | như trên | qua |
| Quy luật lượt dùng (rapid): đơn đã có mã gọi Redeem lại → `ErrOrderHasCoupon` đứng trước `exhausted`; used_count = dòng active, không vượt max_uses | `internal/modules/promotion` `TestRedemption_Invariants` | như trên | lượt 1 (run 47487201055) FAIL: "exhausted, mong dup" (đơn đã có chính mã maxUses 1) → `Redeem` kiểm "đơn đã có mã" trước khi trả `exhausted` như trước; lượt 2 qua |
| Cổng tĩnh | — | như trên | `static: success` |

## Test bị xóa hoặc tắt

- `TestEvaluate` ca "không kiểm lượt" (UsedCount = MaxUses → vẫn giảm) được thay bằng các ca `usageCases`: `Evaluate` nay kiểm hết lượt theo yêu cầu Task 679; ca "còn lượt thì không chặn" giữ ý còn lại của ca cũ.

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 1, 05/12/2026). Không phát hiện ảnh hưởng tính đúng.

- Đã đối chiếu: `Check` giữ `RemainingUses` như cũ (0 khi hết lượt, nil khi lý do khác; test cũ `redeem_test.go` khớp); `Redeem` hoãn `exhausted` tới sau "đơn đã có mã", `IncrementUsed` có điều kiện giữ, dòng mã khóa nên `UsedCount` đúng; sửa đơn đổi mã (LockCoupons → Detach → Redeem) đọc lại dòng sau Detach, giữ mã cũ dùng `Reprice` (không qua `rejectReason`); không còn nơi gọi khác.
- Ghi chú không chặn: mã vừa hết lượt vừa sai khách, gọi Redeem cho đơn đã có mã nay ra `ErrOrderHasCoupon` thay `bound_other` (chỉ khi bên gọi dùng sai); chưa có test HTTP cho việc mã hết lượt sai SĐT không còn tính lần sai ở `coupon_guard`.
