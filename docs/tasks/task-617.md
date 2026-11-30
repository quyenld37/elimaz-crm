# Task 617 — dọn sau chuyển ui/: bỏ danh sách legacy, sửa hiển thị dòng, CSS chết

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ console). Ký hiệu TS: `DataTable` không đổi chữ ký, chỉ chú thích `rowClass` (thêm lớp `is-open`); `Dialog` đã có `busy` từ trước (ui/Dialog.tsx), không đổi.
- Gói phụ thuộc ngược: không áp dụng (không đổi Go).
- Operation OpenAPI: không.
- Chỗ dùng trên màn hình: `eslint.config.js` + `eslint-legacy-ui.json` (xóa, mảng rỗng); FeedbackList (dòng đang mở, lớp `fb-who`); PendingDraftsPage (cột Hết hạn canh phải); ImageManager qua `products.css`; 8 hộp ghi thêm `busy` (ServiceKeys ×2, SendStatus, RoleEdit, CreateCustomerDialog, CarrierAccountForm, CredentialsDialog, CarrierAccountDetail, StaffList); trang Bộ component mục Bảng (dòng is-open, is-muted).
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: vitest toàn console, tsc, eslint toàn console; ci-task một lần.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: DataTable (`rowClass`), Dialog (`busy`), luật `.ui-dt tr.is-err/.is-muted` đã có trong ui/ui.css.
- Dùng lại / viết mới vì: dùng lại hết; chỉ thêm một luật CSS `.ui-dt tr.is-open td` (trạng thái dòng đang mở chưa có ở DataTable).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng: task chỉ đổi console (lint, CSS, thuộc tính `busy`); không chạm database, tiền, quyền, hàng đợi, khóa, giao dịch. Mục 5/6: không áp dụng — không có đường ghi mới, không có truy vấn.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Danh sách ngoại lệ legacy bị xóa, luật ui/ áp mọi màn | `lint-guard.test.ts` | `cd console && npx vitest run` (lượt trước, toàn console) | qua; eslint toàn console 0 lỗi |
| Dòng đang mở/lỗi/mờ có nền (is-open, is-err, is-muted) | `DataTable.test.tsx`, GalleryTables | vitest | qua |
| Cột Hết hạn canh phải | `PendingDraftsPage.test.tsx` (lớp ui-dt-r) | vitest | qua |
| 8 hộp ghi khóa đóng khi đang ghi (`busy`) | `lint-guard.test.ts` ghim prop busy | vitest | qua |
| Cổng tĩnh (prettier, console-check, arch, lint…) | ci-task | ci-task.sh một lượt | CI-TASK XANH (github, run 46365972761); sau đó gộp main (không đụng tệp console), áp lại bản vá sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Quyết định thay chủ shop

Không có quyết định mới; `Dialog.busy` đã có từ trước nên chỉ truyền `busy` ở 8 hộp ghi.

## Việc phát hiện thêm

- `console/src/screens/khach/ImportDialog.tsx:179` và `TagRuleEditor.tsx:289`: `Dialog` bọc luồng ghi nhưng chưa truyền `busy` (Esc đóng được lúc đang ghi; không sai dữ liệu). Ngoài 8 hộp của task, để task sau.

## Reviewer

Kết luận: ĐẠT (không có phát hiện ảnh hưởng tính đúng).

Tệp reviewer đọc toàn bộ: FeedbackList.tsx, feedback.css, ui/DataTable.tsx(+test), ui/Dialog.tsx, ui/index.ts, eslint.config.js, lint-guard.test.ts, products.css, article.css, order-requests.css, SendStatus.tsx, CredentialsDialog.tsx, CreateCustomerDialog.tsx, GalleryTables.tsx. Đọc một phần + đối chiếu diff (thay đổi là một dòng `busy`/`align`): StaffList, ui.css, styles.css, ImageManager, CarrierAccountDetail/Form, PendingDraftsPage(+test), RoleEdit, ServiceKeys.
Ghi chú reviewer: `.fb-who` là luật CSS bắt đầu có tác dụng (luật `.fb .who` cũ chưa từng khớp); ca lint "danh sách chỉ chứa tệp còn tồn tại" được thay bằng ca "tệp json không còn".
