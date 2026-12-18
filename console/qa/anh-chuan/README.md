# Ảnh chuẩn của trang khung

Ảnh để `qa/so-anh.spec.ts` so (bước 3 làm lại giao diện, Task 718): `<ca>-<bề ngang>.png`, ca lấy từ `qa/khungCases.ts`,
bề ngang 1512 (cao 767) và 390 (cao 844), chụp bằng Chromium trên GitHub (`ubuntu-24.04`).

Ảnh ở đây chỉ đổi khi chủ shop đã OK ảnh của đúng bản mã đó:

1. Chủ shop xem ảnh duyệt (workflow `mau-giao-dien`) và OK.
2. Chạy tay workflow `do-vo` trên đúng commit đó, bật `cap-nhat-anh-chuan`.
3. Tải artifact `anh-chuan-moi`, chép các tệp `.png` vào thư mục này, commit kèm câu "chủ shop OK ảnh ngày …".

Ca chưa có ảnh chuẩn bị bỏ qua (báo cáo ghi "chưa có ảnh chuẩn chủ shop OK"); ảnh lệch thì CI đỏ, artifact `so-anh`
có ảnh mong đợi, ảnh thật và ảnh khác nhau.
