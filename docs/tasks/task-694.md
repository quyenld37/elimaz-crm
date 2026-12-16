# Task 694 — Test thuộc tính tiền giảm của mã (promotion.Evaluate)

Kế hoạch: không có trong kế hoạch; chủ shop 16/12 ("biến lỗi đã sửa thành property test", "làm toàn bộ mục còn lại"). Loại việc (quy trình mục 3): A (chỉ thêm test, không đổi mã chạy)

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ thêm tệp `_test.go`)
- Gói phụ thuộc ngược (go list): không đổi (tệp test không vào bản build)
- Operation OpenAPI bị chạm, oasdiff: không có
- Chỗ dùng trên màn hình: không có
- Câu sqlc, bảng, pha migration: không có (test thuần, không cần database)
- Test sẽ chạy: `TestEvaluate_MoneyInvariants` trong `internal/modules/promotion`

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `pgregory.net/rapid` đã dùng ở `promotion` (redemption) và `internal/modules/order/internal/pricing/property_test.go`; `baseCoupon`, `baseInput`, `ptr` có sẵn trong `evaluate_test.go`
- Dùng lại / viết mới vì: dùng lại rapid và các hàm dựng của `evaluate_test.go`; viết mới chỉ phần bất biến tiền

## Soát thiết kế

- 5.1–5.12: không áp dụng: chỉ thêm test, không đổi kiến trúc hay mã chạy.
- 6.1–6.13: không áp dụng: `Evaluate` là hàm thuần, test không chạy đồng thời và không chạm database.

## Giao diện

không áp dụng

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 0 ≤ giảm ≤ tiền tính giảm; giảm > 0 ⇔ không có lý do từ chối | TestEvaluate_MoneyInvariants | `go test -count=1 -run TestEvaluate_MoneyInvariants ./internal/modules/promotion/` | ok (máy Mac, test thuần không Docker) |
| Dưới đơn tối thiểu → ReasonMinSubtotal | TestEvaluate_MoneyInvariants | như trên | ok |
| Phần trăm = floor(tiền × giá trị / 10000) (big.Int), chặn bởi giảm tối đa; cố định = min(giá trị, tiền) | TestEvaluate_MoneyInvariants | như trên | ok |
| Phần trăm không chặn: tiền lớn hơn thì giảm không nhỏ hơn | TestEvaluate_MoneyInvariants | như trên | ok |
| Cổng kiểm cả task | — | `scripts/agent/ci-task.sh` (GitHub) | xanh (chạy trước khi chép sang worktree `ui-1612-khach-kho`, theo tệp giao việc 16/12) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (agent reviewer, Sonnet, 16/12, review `git diff --cached` 2 tệp)

- Đối chiếu từng bất biến với `evaluate.go`: `drawCoupon` bỏ `MaxUses` nên `rejectReason` luôn rỗng, test đi thẳng tới `amountOf`; công thức big.Int khớp `percentOf`; ca `base=0` cho `zero_discount` vẫn qua.
- Không thấy nguồn gãy giả (test thuần, không đồng hồ, không database); sửa làm tròn, bỏ trần, bỏ chặn "giảm quá đơn" đều bị bắt.
- Phát hiện phải sửa: không có. Ghi chú: đường dẫn `pricing/property_test.go` sai nhẹ (đã sửa ở mục Tái dùng).
