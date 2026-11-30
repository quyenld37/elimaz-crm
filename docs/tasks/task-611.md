# Task 611 — lease 15 phút việc sinh nhật/đơn nháp + báo động

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ THÊM `queue.Kind.WorstCaseToFinalAttempt` (0 chỗ tham chiếu có sẵn; 2 chỗ dùng mới, đều trong test). Không đổi ký hiệu nào có sẵn.
- Gói phụ thuộc ngược (go list): `queue` được nhiều gói nhập, nhưng chỉ thêm một phương thức nên không gói nào đổi hành vi; test mới nằm ở `queue`, `promotion`, `order`.
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: không.
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: `TestKindWorstCaseToFinalAttempt`, `TestBirthdayRunKind_FailureReachesDeadBeforeExpiry`, `TestExpireDraftsKind_FailureIsDeadNotExpired` (chạy lẻ); cả gói ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `queue.NextDelay`, `queue.RetrySchedule`, `queue.Policy` (hạn sống, số lần), luật cảnh báo `dead:` của `observability/rules.go`, `schedules.Schedule`.
- Dùng lại / viết mới vì: dùng lại `NextDelay` cho tính thời gian chờ; viết mới một hàm nhỏ tính "lần chạy cuối trễ nhất" vì chưa có hàm nào tính được từ Policy.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x: không áp dụng: chỉ thêm một hàm thuần tính toán và test, không đổi bảng, view, sự kiện, lệnh ngoài. 6.x: không áp
dụng: không đường ghi, không khóa, không đồng thời.

## Điều tra (kết quả của việc sau 233)

Giả thuyết của brief: việc sinh nhật và việc đơn nháp lỗi hạn sống 15 phút (lease) mà không báo động. Đối chiếu mã:
- Không có hạn "15 phút" ở hai việc này. Cái 15 phút là của việc chụp tồn (233, `DefaultPolicy` 8 lần + hạn 15 phút → expired
  trước khi dead; đã sửa ở 233 bằng bỏ `ExpiresAfter`).
- Lease thật của hàng đợi là 90 s (`defaultLease`), `Timeout` mỗi lần bị cắt ≤ lease/2 = 30 s; không có đường nào để một lần chạy
  sống quá lease mà không bị hủy, nên không cần gia hạn lease.
- Sinh nhật (`birthdayRunKind`): 3 lần, hạn sống 1 giờ; lần 3 trễ nhất sau 2·30 s + 6 s + 36 s ≈ 102 s ≪ 1 giờ → lỗi mãi thì tới
  dead, luật `dead:task.promotion.birthday_run` báo. Đơn nháp (`expireDraftsKind`): MaxAttempts 1 → lỗi là dead ngay
  (không có lần chờ pending nào có thể hết hạn), luật `dead:` báo.
- Kết luận: KHÔNG tái hiện được lỗi; không sửa hành vi. Để khỏi quay lại lỗi kiểu 233, thêm hàm `Kind.WorstCaseToFinalAttempt`
  và hai test khóa bất biến "lỗi tới dead trước khi expired" cho hai việc này.

## Quyết định thay chủ shop

- **QĐ-611-1 — không thêm kiểm tra chung trong `schedules.Registry.Define`.** Đã thử: Define từ chối lịch có thời gian tới lần chạy
  cuối ≥ hạn sống. Ba lịch hợp lệ có chủ đích bị chặn (`datadeletion` 60 s, `flash tick` 15 s, `alertjobs` 60 s: việc tần suất
  cao, kỳ sau thay việc cũ nên expired là đúng thiết kế). Đã hoàn tác; chỉ khóa hai việc nêu tên bằng test. Phương án khác: danh sách
  ngoại lệ trong Define (thêm một cơ chế phải bảo trì, ngoài phạm vi). Dễ đảo ngược: chỉ thêm test.
- **QĐ-611-2 — không gia hạn lease, không thêm báo động riêng.** Không có đường lỗi nào cần chúng (xem Điều tra); thêm sẽ là việc
  không ai yêu cầu.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Thời gian tới lần chạy cuối tính đúng theo RetrySchedule, jitter cao nhất | `TestKindWorstCaseToFinalAttempt` | `go test -race -count=1 -run '^TestKindWorstCaseToFinalAttempt$' ./internal/platform/queue/` | `ok … queue 1.546s` |
| Sinh nhật: lỗi mãi tới dead trong hạn sống | `TestBirthdayRunKind_FailureReachesDeadBeforeExpiry` | `go test -race -count=1 -run '^TestBirthdayRunKind_FailureReachesDeadBeforeExpiry$' ./internal/modules/promotion/` | `ok … promotion 1.554s` |
| Đơn nháp: một lần, lỗi là dead ngay | `TestExpireDraftsKind_FailureIsDeadNotExpired` | `go test -race -count=1 -run '^TestExpireDraftsKind_FailureIsDeadNotExpired$' ./internal/modules/order/` | `ok … order 1.591s` |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Việc đơn nháp (hạn sống 15 s) mà worker nghẽn quá 15 s thì thành expired, không có cảnh báo `dead:`; kỳ sau thay thế nên lành tính.
  Luật cảnh báo "hàng đợi nghẽn" (`queueLagRule`) có sẵn bao phủ ca này; không làm thêm (ngoài phạm vi).
- `TestExpireDraftsKind_FailureIsDeadNotExpired` lấy `Schedules[0]` của `order.Background`; nếu module thêm lịch lên đầu thì phải tìm theo tên.

## Reviewer

Kết luận: ĐẠT (reviewer, 30/11; không có phát hiện phải sửa). Reviewer đối chiếu kết luận điều tra với worker.go (lease 90 s,
Timeout 30 s, recordFailure → markDead), jobs.sql (RequeueLeaseExpired, ListLeaseExpiredTerminal, ExpirePending chỉ chạm pending),
rules.go (luật dead:), ticker.go (DedupeKey theo kỳ); tính tay các ca của hàm: khớp. Không có tệp màn hình bị sửa.
