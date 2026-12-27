---
paths:
  - "console/**"
  - "docs/plan/**"
  - "docs/luong-nhanh/**"
---

# Luật màn hình nhân viên (React + Vite)

1. Giao diện theo `DESIGN.md`, quy trình theo `CLAUDE.md`, đều ở gốc `apps/crm`.
2. Gọi API **chỉ** qua client sinh trong `console/src/api/` (không sửa tay). Không `fetch` thẳng tới `/api/v1`, trừ lớp realtime `console/src/realtime/`.
3. Không `any`, không ép kiểu (`as`) trên dữ liệu từ API. Kiểu sai thì sửa hợp đồng OpenAPI rồi sinh lại.
4. Mọi yêu cầu ghi mang header `Idempotency-Key` sinh khi người dùng bắt đầu thao tác; tự thử lại thì giữ nguyên khóa.
5. Câu chữ hiển thị là tiếng Việt cho nhân viên; băng báo dùng đúng câu của spec 04 mục 6.
6. Mã dùng chung của màn hình nằm trong `console/src/shared/` và có trong danh mục dùng chung.

## Nội dung màn (mọi module)

7. **Giống Nhanh:** mở đúng màn đó trên Nhanh (chỉ xem), chép đủ khối, cột, nút theo thứ tự. Dựng xong so lại từng mục. Muốn thêm, bớt, đổi tên thì hỏi
   chủ shop trước.
8. **Không lặng lẽ bỏ bớt:** so từng mục với nguồn (Nhanh; Nhanh không có thì yêu cầu của chủ shop), mỗi mục ghi trong plan một trong ba: **làm**, **khóa** (chưa
   làm được thì vẫn hiện, có khóa), **bỏ**. Bỏ thì phải hỏi chủ shop.

## Bẫy đã gặp

- Màn hình chỉ vẽ hành vi máy chủ thật sự làm (quyền, chặn, lỗi); ca lỗi API có trạng thái riêng; mock khớp quyền thật.
- Danh sách phân trang: còn `nextCursor` thì chưa phải "hết"/"0"; PATCH chỉ gửi trường người dùng đổi.
- Màn hình lúc đang tải, đang lưu, vừa 403: không vẽ như rỗng hay bảng cũ; khóa mọi thao tác khi một lần ghi đang chạy.
- `<Input type="date">`, `datetime-local` không phải shadcn: lịch là của trình duyệt. Dùng `DateField`, `DateTimeField`. Tự kiểm shadcn bằng cách mở
  từng popup, từng menu ra xem, không chỉ đọc tên component.
