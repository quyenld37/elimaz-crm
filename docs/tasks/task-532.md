# Task 532 — Tên lượt GitHub Actions nói rõ đang test gì

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ shell, workflow YAML, test Go ở `tests/deploy`).
- Gói phụ thuộc ngược (go list): không (`tests/deploy` là gói test cuối).
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: không.
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: `tests/deploy` (remote_ci_test.go: ca run-name/input title, ca tên mặc định theo cách gọi) — gói này chạy ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: danh mục chỉ có hàm Go; việc này là shell. Đã xem fake gh và `remoteEnv` của remote_ci_test.go.
- Dùng lại / viết mới vì: dùng lại `newRemoteEnv`, fake gh (ghi lệnh vào log) để kiểm `-f title=…`; hàm dựng tên viết mới trong remote-test.sh vì chưa có chỗ nào dựng tên lượt.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng 5.x/6.x (không database, tiền, quyền, hàng đợi, đồng thời): chỉ đổi nhãn hiển thị của lượt CI. Chuỗi tên: chỉ số task + tên task trong tệp task, bỏ ký tự điều khiển, cắt 80 ký tự; không dữ liệu khách; truyền cho `gh` bằng một tham số riêng (không qua eval) nên không chèn lệnh.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| run-name + input title (string, không bắt buộc) | TestRemoteWorkflow_RunNameAndTitleInput | `go test -count=1 -run 'TestRemoteWorkflow_RunNameAndTitleInput\|TestRemoteTest_' ./tests/deploy/` | ok (đỏ trước khi code: 2 test FAIL) |
| tên theo cách gọi: task / gộp / E2E / thử tải / mặc định / CRM_CI_TITLE làm sạch ≤ 80 | TestRemoteTest_TitleByCaller (8 ca) | như trên | ok 36,7 s |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Task ngoài tệp PLAN (việc nhỏ của điều phối). Không sửa `scripts/agent/ci-task.sh` (không cần): remote-test.sh tự lấy số và tên task từ tệp task đang chạy của worktree nên ci-task có tên đúng mà không đổi dòng nào. merge-test.sh chỉ thêm chú thích.

## Quyết định thay chủ shop

- Tên task cắt 50 ký tự, cả tên lượt ≤ 80: để vừa cột danh sách Actions. Phương án khác: không cắt (tên dài làm vỡ danh sách).
- Lượt không rõ cách gọi (không nhãn gộp, không tệp task) → "test-remote" như cũ, không bịa tên.

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT. Không có phát hiện ảnh hưởng tính đúng. Đã xác nhận: không chèn lệnh (tên truyền bằng một tham số `gh`, `inputs.title` chỉ ở `run-name`), chuỗi làm sạch bằng `python3 -I` qua argv, không dữ liệu khách. Ghi chú không bắt buộc: ca làm sạch chưa thử ký tự xuống dòng (`isprintable` đã loại).
