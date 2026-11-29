# Task 550 — Sửa e2e TestLaunchDrill_GatesAndStop (me.userId)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m7-dang-nhap-khoi-dong.md` (test e2e của Task 270). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài: không đổi (chỉ thân hàm test `TestLaunchDrill_GatesAndStop`, 0 chỗ tham chiếu)
- Gói phụ thuộc ngược: không có (gói test `tests/e2e`)
- Không đổi operation. Schema `Me` (openapi.yaml) có `userId`, không có `id`: test đọc sai khóa
- Không có
- Không có
- go vet ./tests/e2e/ (biên dịch). E2E không chạy trong lúc làm task (luật chủ shop 24/11)

## Tái dùng

- Không cần mã mới; sửa một khóa JSON
- Dùng lại `r.mustCall`; không viết mới

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5, 6: không áp dụng: chỉ sửa tên khóa trong test e2e, không đụng database, tiền, quyền, hàng đợi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Test đọc đúng `userId` của /me | TestLaunchDrill_GatesAndStop | `go vet ./tests/e2e/` | VET_OK (biên dịch qua) |

## Test bị xóa hoặc tắt

(không có)

## E2E viết sẵn, chưa chạy

- `TestLaunchDrill_GatesAndStop` (tests/e2e/launch_drill_test.go): sửa `me["id"]` thành `me["userId"]`; chưa chạy, chờ lượt e2e cuối.

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, không có phát hiện phải sửa; bằng chứng mới là biên dịch qua go vet, e2e chạy ở lượt cuối).
