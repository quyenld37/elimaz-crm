# Task 566 — C0 commit mockup ux-2911, luật màn chỉ dùng ui/

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không áp dụng: task chỉ đổi tài liệu (mockup HTML/ảnh, CLAUDE.md), không đụng mã Go, SQL, OpenAPI, màn hình
- Gói phụ thuộc ngược (go list): không áp dụng: task chỉ đổi tài liệu (mockup HTML/ảnh, CLAUDE.md), không đụng mã Go, SQL, OpenAPI, màn hình
- Operation OpenAPI bị chạm, oasdiff: không áp dụng: task chỉ đổi tài liệu (mockup HTML/ảnh, CLAUDE.md), không đụng mã Go, SQL, OpenAPI, màn hình
- Chỗ dùng trên màn hình: không áp dụng: task chỉ đổi tài liệu (mockup HTML/ảnh, CLAUDE.md), không đụng mã Go, SQL, OpenAPI, màn hình
- Câu sqlc, bảng, pha migration: không áp dụng: task chỉ đổi tài liệu (mockup HTML/ảnh, CLAUDE.md), không đụng mã Go, SQL, OpenAPI, màn hình
- Test sẽ chạy: không áp dụng: task chỉ đổi tài liệu (mockup HTML/ảnh, CLAUDE.md), không đụng mã Go, SQL, OpenAPI, màn hình

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: không áp dụng: task chỉ đổi tài liệu (mockup HTML/ảnh, CLAUDE.md), không đụng mã Go, SQL, OpenAPI, màn hình
- Dùng lại / viết mới vì: không áp dụng: task chỉ đổi tài liệu (mockup HTML/ảnh, CLAUDE.md), không đụng mã Go, SQL, OpenAPI, màn hình

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

không áp dụng: task chỉ đổi tài liệu (mockup HTML/ảnh, CLAUDE.md), không đụng mã Go, SQL, OpenAPI, màn hình

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Mockup ux-2911 đủ tệp trong git | không áp dụng (tài liệu) | `diff -rq` thư mục gốc và worktree | không khác biệt sau khi chép |
| Luật ui/ trong CLAUDE.md mục Màn hình | không áp dụng | `grep -n 'Màn chỉ dùng' CLAUDE.md` | có 1 dòng |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: không cần reviewer (task chỉ đổi tài liệu).

## Quyết định thay chủ shop

- Đề xuất không ghi sẵn "đúng chữ" của luật; tôi soạn ngắn từ dòng C1 (lint chặn `<dialog>`, `<table>`, `btn`; danh sách ngoại lệ giảm dần) và M7. Dễ sửa chữ sau. Task 560 đã commit index + một phần ảnh, nên chỉ chép phần còn thiếu, không trùng.
