# Task 530 — Sửa e2e TestMotDonDiTron_Script sau 526 (đồng bộ địa giới 409)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ sửa `scripts/demo/mot-don-di-tron.sh`).
- Gói phụ thuộc ngược: không có; chỉ `tests/e2e` (TestMotDonDiTron_Script) chạy script.
- Operation OpenAPI: không đổi (chỉ gọi `syncCarrierLocations`, `listUnmappedCarrierLocations`).
- Màn hình: không.
- sqlc, bảng, migration: không.
- Test: `bash -n`; e2e `TestMotDonDiTron_Script` chạy từ xa trên GitHub (CRM_CI_E2E=1).

## Tái dùng

- Đã kiểm: dùng lại hàm `unmapped_ours` có sẵn trong script; không có mã Go mới.
- Dùng lại; không viết mới.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng: không đổi đường ghi, khóa, truy vấn hay quyền; script chỉ đọc trạng thái trước khi gọi API đồng bộ. Nguyên nhân 409: `SyncLocations` chỉ nhận tài khoản mode api có khóa (`ErrAccountTransition`); tài khoản e2e (mode api mặc định, không có khóa `credential_enc`) đã seed sẵn hai mã khớp (`seedFakeLocations`), nên `unmapped_ours` = 0 và bước đồng bộ được bỏ qua. Chữ "tài khoản tay" trong chú thích script nên đọc là "tài khoản không có khóa".

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Script cú pháp đúng | `bash -n` | `bash -n scripts/demo/mot-don-di-tron.sh` | OK |
| Demo một đơn không còn 409 ở bước đồng bộ địa giới | `TestMotDonDiTron_Script` (tests/e2e) | `CRM_CI_E2E=1 CRM_CI_STATIC=false CRM_CI_RUNNER=github scripts/ci/remote-test.sh <tree> <base> <gói rỗng>` (run 46160073217) | không có dòng FAIL cho TestMotDonDiTron_Script; chỉ 4 test M3 đỏ (xem Việc phát hiện thêm) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Quyết định thay chủ shop

QĐ-530-a: sửa script (chỉ đồng bộ khi còn mã chưa khớp), không nới API. Phương án khác: chấp nhận 409 là đạt — bị bỏ vì che lỗi thật.

## Việc phát hiện thêm

Cùng lượt e2e (run 46160073217) đỏ 4 test không liên quan script này: TestM3FullFlow (429 rate_limited ở GET cod-statements, m3_full_flow_test.go:277), TestM3FullFlow_CarrierReturn (chờ vận đơn returned quá 5 s), TestM3TwoSellers (A đọc vận đơn của B được 200, muốn 404; hãng giả dùng chung FC00000001 giữa các test chạy song song?), TestM3Chaos_StatementBatchRestart; console-e2e đỏ (bỏ qua theo giao việc). Chưa sửa (ngoài phạm vi); điều phối cần giao task riêng.

## Reviewer

Kết luận: ĐẠT (reviewer, 28/11). Không có phát hiện ảnh hưởng tính đúng; đã đối chiếu `area_locations.go:94-95`, `errors_fulfillment.go:45`, `stack_test.go:284-303`, `locations.sql:31-45`. Ghi chú: sửa chữ "tài khoản tay" thành "tài khoản không có khóa" (đã ghi ở Soát thiết kế).
