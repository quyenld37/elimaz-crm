# Task 590 — Sửa e2e chập chờn: cổng máy giả bị trùng (fakecarrier bind)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ gói test `tests/e2e`; thêm helper không xuất `startRoleOnFreePort`, `startRoleOnPort`, `tryStartOnPort`; `newOrderRunWith` giữ chữ ký, 2 chỗ gọi `newOrderRun*` không đổi)
- Gói phụ thuộc ngược (go list): không có gói nào nhập `tests/e2e`; không đổi mã chạy thật (`cmd/crm`, `tools/fakecarrier` giữ nguyên)
- Operation OpenAPI bị chạm, oasdiff: không có
- Chỗ dùng trên màn hình: không có
- Câu sqlc, bảng, pha migration: không có
- Test sẽ chạy: `go vet ./tests/e2e/` ở máy; e2e Go chạy ở GitHub (điều phối: CRM_CI_E2E=1 remote-test.sh), gồm test mới `TestStartRoleOnPortRetriesWhenPortTaken`

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `freePort`, `startRole`, `waitReady` trong `tests/e2e/boot_test.go` (helper test, không thuộc danh mục platform)
- Dùng lại / viết mới vì: dùng lại `startRole`, `waitReady`, `freePort`; viết thêm lớp thử lại vì `freePort` đóng listener rồi mới bind nên có race giữa các test song song

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Phần lớn không áp dụng: chỉ đổi test e2e, không đụng database, tiền, quyền, hàng đợi. 6.x (đồng thời): nguyên nhân là race chọn cổng (check-then-bind) giữa test song song; sửa bằng thử lại cổng khác khi tiến trình thoát trước lúc sẵn sàng, tối đa 5 lần; goroutine chờ `waitReady` luôn được chờ kết thúc (hủy ctx rồi `<-ready`), không rò.

## Quyết định thay chủ shop

- Không đổi `tools/fakecarrier` để nhận listener hay `PORT=0` (task dặn không đổi mã chạy thật; hãng giả không in cổng thật ra). Chọn thử lại cổng ở phía test: an toàn, dễ đảo. Phương án khác: truyền listener qua `ExtraFiles` (cần sửa mã fakecarrier).
- `newOrderRunWith` phải dựng lại cả stack khi trùng cổng vì URL hãng giả được nối vào ingest/client trước khi hãng giả chạy.
- Chưa áp cho `bootAndStop`, `TestHealthcheckCommand`, `TestBootMissingVariableFails` (chạy binary `crm` thật, không phải máy giả; ngoài phạm vi).

## E2E viết sẵn, chưa chạy

`TestStartRoleOnPortRetriesWhenPortTaken` (tests/e2e/startport_test.go); các test dùng ingest/hãng giả đã chuyển sang helper mới.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Trùng cổng → thử cổng khác, tiến trình sẵn sàng | TestStartRoleOnPortRetriesWhenPortTaken | `remote-test.sh <tree> <base> <rỗng>` với CRM_CI_E2E=1 CRM_CI_STATIC=false CRM_CI_RUNNER=github, 2 lần liên tiếp | run 46257606118 và 46258254271: job `e2e` (Go) success cả hai (console-e2e Playwright đỏ, ngoài phạm vi, không tính) |
| Biên dịch, vet, lint, test kiến trúc | TestLintCleanOnRealCode (static) | `ci-task.sh` | CI-TASK XANH, run 46261784693 (sau 2 lần đỏ lint errcheck/S1005 đã sửa) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT. Không có phát hiện về tính đúng. Ghi chú không bắt buộc: khe hở rất hẹp nếu tiến trình khác trong test song song bind đúng cổng và trả 200 ở /health; stdout/stderr các lần thử đầu chỉ còn dòng log mã thoát; bootAndStop, TestHealthcheckCommand, TestBootMissingVariableFails chưa áp (chạy binary crm thật, ngoài phạm vi).
