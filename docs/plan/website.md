# Plan module Website

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/website.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** đổi banner, bộ phối và cách nhận đơn của website ELIMAZ ngay trong CRM.

**Phạm vi:** chủ shop chốt 20/12 là để ở nhóm cuối, sau 7 module chính. Website đang chạy lấy banner, bộ phối, hãng giao từ trang admin cũ. Vì vậy **mọi việc dưới đây đang khóa**; mở khóa khi website chuyển sang lấy dữ liệu từ CRM.

**Nguồn:** menu Website của Nhanh là bộ dựng web của Nhanh, không áp vào website của shop. Các màn dưới đây lấy từ trang admin đang dùng và máy chủ CRM đã làm theo nó.

## Tiến độ

- [ ] 1. Menu: hiện các mục, khóa hết

**Để sau, đang khóa:**

- [ ] 2. Banner trang chủ
- [ ] 3. Bộ phối
- [ ] 4. Hãng giao trên website
- [ ] 5. Nhận đơn từ website
- [ ] 6. Khóa kết nối
- [ ] 7. Các mục Website của Nhanh

## Việc 1. Menu

**Mở từ đâu:** menu trái "Website". **Hiện gì:** Banner, Bộ phối, Hãng giao, Nhận đơn, Khóa kết nối; rồi các mục Website của Nhanh (chủ shop 23/12: hiện, khóa): Nội dung, Cài đặt, Menu, Tin tức, Tag, Album, Liên hệ, Newsletter, Javascript, Ngôn ngữ, User đăng nhập. Tất cả chữ mờ, có ổ khóa. **Bấm từng bước, khóa gì, khi lỗi:** không có gì thêm. **API và cách kiểm:** không cần.

## Việc 2 (khóa, để sau). Banner trang chủ

**Mở từ đâu:** Website → Banner.

**Hiện gì:** danh sách banner theo thứ tự trên trang chủ, tối đa 8: ảnh, loại (chiến dịch, bán chạy, hàng mới, danh mục, ảnh tải lên), tiêu đề, thời gian, đang hiện hay ẩn và vì sao. Bản xem trước máy tính và điện thoại.

**Bấm từng bước:** Thêm → chọn loại → ảnh máy tính, ảnh điện thoại, link → Xem trước → Lưu → website đổi. Kéo để đổi thứ tự.

**Khóa gì:** không có. **Khi lỗi:** ảnh quá nhỏ, quá nặng → nói cỡ cần. Chiến dịch hết hạn → banner tự ẩn, ghi lý do.

**API và cách kiểm:** `getBanners`, `saveBanners`, `previewBanners`: đủ. Kiểm: 8 banner, thiếu ảnh điện thoại, hai người cùng sửa.

## Việc 3 (khóa, để sau). Bộ phối

**Mở từ đâu:** Website → Bộ phối.

**Hiện gì:** thư viện bộ phối (tối đa 500), bộ đang ở trang chủ (tối đa 6). Mỗi bộ: ảnh, tên, 1 đến 3 món, chấm đặt trên ảnh, chiều cao và size người mẫu, thời gian hiện.

**Bấm từng bước:** Thêm → chọn ảnh từ sản phẩm → bấm lên ảnh để đặt chấm → chọn món → Lưu. Bật "Hiện ở trang chủ".

**Khóa gì:** không có. **Khi lỗi:** món hết hàng hoặc ngừng bán → bộ tự ẩn, ghi lý do.

**API và cách kiểm:** `getLooks`, `saveLooks`, `previewLooks`: đủ. Kiểm: 500 bộ, món vừa hết hàng.

## Việc 4 (khóa, để sau). Hãng giao trên website

**Mở từ đâu:** Website → Hãng giao. **Hiện gì:** các hãng khách được chọn, thứ tự, hãng ưu tiên, phí dự phòng khi hãng không báo giá được (0 đến 500.000đ).

**Bấm từng bước:** bật, tắt, kéo thứ tự → Lưu → trang thanh toán đổi. **Khóa gì:** hãng chưa kết nối; hiện CRM chỉ có SPX.

**Khi lỗi:** tắt hết hãng mà không có phí dự phòng → cảnh báo khách không đặt được.

**API và cách kiểm:** `getWebCarrierSettings`, `saveWebCarrierSettings`, `reorderWebCarriers`, `updateCarrierAccount`. Kiểm: một hãng, không hãng nào.

## Việc 5 (khóa, để sau). Nhận đơn từ website

**Mở từ đâu:** Website → Nhận đơn. **Hiện gì:** một công tắc lớn: đang nhận hay tạm dừng, ai đổi, lúc nào, lý do.

**Bấm từng bước:** Tạm dừng → bắt nhập lý do → hỏi lại → website báo khách tạm ngưng nhận đơn. Mở lại → nhận ngay.

**Khóa gì:** không có. **Khi lỗi:** không lưu được → nói rõ website vẫn đang ở trạng thái nào.

**API và cách kiểm:** `getWebIntake`, `setWebIntake`. Kiểm: đơn gửi đúng lúc vừa tạm dừng.

## Việc 6 (khóa, để sau). Khóa kết nối

**Mở từ đâu:** Website → Khóa kết nối. Việc kỹ thuật, chỉ người có quyền mới thấy, theo `phan-quyen.md` (bản trước ghi "chỉ Chủ thấy", là vai trò cũ). **Hiện gì:** tên khóa, quyền, ngày tạo, lần dùng cuối.

**Bấm từng bước:** Tạo khóa → **chỉ hiện một lần** → sao chép. Thu hồi → website mất kết nối ngay, hỏi lại trước.

**Khóa gì:** không có. **Khi lỗi:** đóng hộp khi chưa sao chép → tạo khóa mới.

**API và cách kiểm:** `listServiceKeys`, `createServiceKey`, `revokeServiceKey`.

## Việc 7 (khóa, để sau). Các mục Website của Nhanh

Nội dung, Cài đặt, Menu, Tin tức, Tag, Album, Liên hệ, Newsletter, Javascript, Ngôn ngữ, User đăng nhập: thuộc bộ dựng web của Nhanh, website ELIMAZ không dùng. Phần lớn 0 dòng.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Các mục Website của Nhanh (việc 7): bỏ hẳn hay vẫn hiện khóa | **Chủ shop 23/12:** khóa lại đã, tức hiện trong menu Website và có ổ khóa; việc 1 thêm các mục này |
| Khi nào website chuyển sang lấy dữ liệu từ CRM | Chưa có ngày; tới đó mới mở khóa |
