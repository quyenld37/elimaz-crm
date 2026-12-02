# Task 652 — Sửa remote-test.sh tra run GitHub (không lọc event)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ sửa `scripts/ci/remote-test.sh` và test Go ở `tests/deploy`; không đổi ký hiệu xuất)
- Gói phụ thuộc ngược (go list): không có (`tests/deploy` là gói test, không ai nhập)
- Operation OpenAPI bị chạm, oasdiff: không
- Chỗ dùng trên màn hình: không. Người gọi script (ci-task, merge-test) giữ nguyên tham số và mã thoát 0/1/2/3
- Câu sqlc, bảng, pha migration: không
- Test sẽ chạy: `go test -run '^TestRemoteTest_' ./tests/deploy/` (chỉ các test remote-test; ca mới `TestRemoteTest_FindsRunWhenFilteredListEmpty`); ci-task một lần

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` chỉ liệt kê mã Go xuất; việc này là script bash, không có mục nào liên quan. Đã tìm `remote_ci_test.go`: có sẵn `fakeGH`, `newRemoteEnv`
- Dùng lại / viết mới vì: dùng lại gh giả `fakeGH` và `remoteEnv`, thêm một biến môi trường cho gh giả (`FAKE_LIST_FILTERED_EMPTY`); không viết bộ test bash riêng

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x: không áp dụng: không có database, API, module hay tiền. 6.x đồng thời: không áp dụng với dữ liệu; script chỉ tra run theo `headSha` (sha duy nhất của commit tạm), nên hai lượt chạy song song trên hai nhánh ci/* vẫn không lẫn run của nhau. Giữ trần chờ 36 lần × CRM_CI_POLL. Quyết định: tra không lọc `--event`/`--branch`, lấy 50 run gần nhất rồi lọc `headSha` bằng jq (phương án khác: `gh api ...?head_sha=`, bỏ vì gh giả của test đã quen `run list`).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Run list có lọc trả rỗng vẫn tìm ra run theo headSha, không gửi --event/--branch | `TestRemoteTest_FindsRunWhenFilteredListEmpty` (đỏ trước sửa: mã 3 "không tìm thấy run") | `go test -count=1 -run '^TestRemoteTest_' ./tests/deploy/` | `ok elimaz.com.vn/crm/tests/deploy 16.444s` (mọi ca TestRemoteTest_ xanh, giao diện và mã thoát giữ nguyên) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, một lượt). Không có phát hiện ảnh hưởng tính đúng. Ảnh hưởng và bảng bằng chứng khớp mã thật; --limit 50 đủ cho số lượt song song hiện có, sha commit tạm là duy nhất. Reviewer không chạy test (hook chặn), dựa vào CI-TASK XANH run 46931418604. Không có màn hình nên không có danh sách tệp màn.
