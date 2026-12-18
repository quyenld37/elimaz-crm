---
paths:
  - "console/**"
---

# Luật màn hình nhân viên (React + Vite)

1. Giao diện đang làm lại quy trình (chủ shop 18/12/2026): chưa có quy trình mới thì không tự đổi bố cục, kiểu dáng hay hành vi màn hình; hỏi chủ shop.
2. Gọi API **chỉ** qua client sinh trong `console/src/api/` (không sửa tay). Không `fetch` thẳng tới `/api/v1`, trừ lớp realtime `console/src/realtime/`.
3. Không `any`, không ép kiểu (`as`) trên dữ liệu từ API. Kiểu sai thì sửa hợp đồng OpenAPI rồi sinh lại.
4. Mọi yêu cầu ghi mang header `Idempotency-Key` sinh khi người dùng bắt đầu thao tác; tự thử lại thì giữ nguyên khóa.
5. Câu chữ hiển thị là tiếng Việt cho nhân viên; băng báo dùng đúng câu của spec 04 mục 6.
6. Mã dùng chung của màn hình nằm trong `console/src/shared/` và có trong danh mục dùng chung.
