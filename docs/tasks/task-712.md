# Task 712 — Soát property test không bán vượt của chốt comment live

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có. Chỉ hai tệp `_test.go` của gói `live_test`: thêm
  `claimEnv.claimTries` (không xuất ra ngoài gói test); `claimEnv.claim` giữ chữ ký, 25 chỗ gọi không đổi.
- Gói phụ thuộc ngược (go list): không có (tệp test không được gói nào nhập).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: không có.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: gói `internal/modules/conversation/internal/live` (-race) qua ci-task chạy từ xa trên GitHub.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `db.ErrRetryLater`, `db.TransientCode`
  (`internal/platform/db`).
- Dùng lại / viết mới vì: dùng lại hai ký hiệu trên để nhận và in lỗi; số lần chạy đếm bằng biến trong thân
  `tenancy.WithTenant` của test, không thêm gì vào `db`.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.1–5.12: không áp dụng: chỉ đổi test, không đổi gói, API, kiến trúc, code chạy thật.
- 6.1–6.13: không áp dụng cho code chạy thật. Trong test: mỗi goroutine ghi ô riêng của `errs`, `tries`, đọc sau
  `wg.Wait()`; `tries` trong `claimTries` tăng mỗi lần RetryTx chạy thân hàm (đúng ý: đếm cả lần chạy lại).

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

không áp dụng

## Kết luận soát

- Test: `TestClaimProperty_NeverOversellOneClaimPerComment` (gói `conversation/internal/live`). Lần đỏ duy nhất chạy trên
  Mac (worktree pancake, 00:58 16/12); không run GitHub nào đỏ vì test này. Thông điệp lỗi không còn (tệp `.fail` của
  rapid chỉ ghi giá trị rút). rapid đã chạy lại cùng seed mà không ra cùng lỗi → lỗi phụ thuộc thời điểm/tải.
- Soát code: khóa đúng ADR-46 (khách gốc → hội thoại → đơn → tồn theo variant_id tăng dần), giữ hàng bằng UPDATE có
  điều kiện, RetryTx chạy lại 40P01/55P03/40001 tối đa 3 lần; mã đơn lúc đó dùng sequence. Không thấy đường bán vượt.
- Không tái hiện sau 2 lượt GitHub -race: run 49858267956 (phát lại tệp `.fail` 100 lần) và run 49861546435 (4 môi
  trường song song, 1208 ca, 0 lỗi). Tệp test tạm đã xóa.
- Giả thuyết giữ lại: Mac tải nặng làm một lần chốt hết lượt chạy lại → `db.ErrRetryLater` → test coi là "lỗi lạ".
  `ErrRetryLater` lùi cả transaction (không đơn, không giữ hàng, không ghi nhận), API trả 503 retry_later.
- Sửa (phiên điều phối quyết 17/12, chỉ test): property nhận `db.ErrRetryLater` là kết quả hợp lệ (ghi `rt.Logf` kèm
  SQLSTATE, số lần chạy) và vẫn kiểm quy luật ở `checkProperty`; lỗi lạ in đủ lô, thao tác, comment, đầu vào,
  SQLSTATE, số lần chạy. Deadlock thật vẫn bị bắt bởi các test đếm `pg_stat_database.deadlocks` trong
  `claim_concurrency_test.go`.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Không bán vượt, ≤ 1 ghi nhận và ≤ 1 tin riêng mỗi comment; `ErrRetryLater` hợp lệ, lỗi lạ in đủ | `TestClaimProperty_NeverOversellOneClaimPerComment` | `CRM_CI_RUNNER=github` ci-task (race gói `conversation/internal/live`, run 49875943062) | REMOTE-TEST XANH, CI-TASK XANH |
| Không tái hiện lần đỏ cũ | tệp test tạm (đã xóa) | run 49858267956, 49861546435 | 0 lỗi trên 1208 ca + phát lại tệp `.fail` |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: bỏ review — chỉ đổi test; phiên điều phối bật cờ bỏ review cho Task 712 (17/12).
