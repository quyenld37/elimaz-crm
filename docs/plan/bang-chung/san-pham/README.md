# Sản phẩm: nghiệm thu trên máy chủ thật (27/12/2026)

Bấm trên `crm.elimaz.com.vn`, bản `df93b03e`, tài khoản chủ, Chrome, cỡ 1512. Dữ liệu thử: một sản phẩm `[TEST]`, mã
`TEST-2712`, trạng thái Mới, không nhập tồn đầu; thử xong đã xóa, nằm ở mục Đã xóa.

| Việc | Kết quả |
|---|---|
| Danh sách Màu sắc 16 giá trị, Kích thước 4 giá trị | Đạt |
| Lưu khi để trống | Đạt: báo đỏ Tên, Mã, Màu, Size |
| Lưu với mã đã có | Đạt: "Mã này đã có", không tạo thêm |
| Tìm màu gõ không dấu ("den" ra Đen) | Đạt |
| Thêm 2 màu, 2 size; bấm Lưu hai lần liền | Đạt: một sản phẩm, 4 dòng, tự sinh mã vạch |
| Tải ảnh lên | Lần đầu lỗi "Tải lên chưa trọn, chọn lại ảnh"; đạt sau khi chạy lại phần cài đặt kho ảnh: ảnh hiện ở form, chi tiết, danh sách, mục Đã xóa; giá các dòng giữ nguyên |
| Tìm tên không dấu; chi tiết, tab Tồn kho, XNK | Đạt |
| Sửa giá một dòng, thêm màu | Đạt: chỉ dòng đó đổi giá, thêm 2 dòng |
| Hai tab cùng sửa một dòng | Đạt: người lưu sau bị chặn, giá không bị đè |
| Thoát khi chưa lưu | Đạt: có hỏi lại |
| Xóa, xem mục Đã xóa, khôi phục, xóa lại | Đạt: khôi phục đủ 6 dòng, giá còn nguyên |
| Danh mục, Thuộc tính (chỉ xem) | Đạt; số sản phẩm của danh mục gồm cả Ngừng bán, như plan |
| Danh sách ở khung 375 | Đạt: không cuộn ngang |

## Lỗi tải ảnh (đã sửa 27/12)

Kho ảnh chỉ nhận tệp từ địa chỉ `crm-thu…`; gửi từ `https://crm.elimaz.com.vn` bị trả 403 ở bước hỏi trước (CORS).
`CONSOLE_ORIGINS` trong tệp biến đã có cả hai địa chỉ, nhưng container `s3-bootstrap` tạo ngày 30/11, trước lần sửa
15/12, nên luật CORS của `crm-tmp` chưa được đặt lại. Không phải lỗi mã.

Đã sửa bằng cách tạo lại container đó (chủ shop OK). Kiểm lại câu hỏi trước: hai địa chỉ của CRM trả 200, địa chỉ lạ
trả 403. Cách làm ghi ở `docs/RUNBOOK.md`, mục "Đổi địa chỉ CRM".

## Thử nốt tối 27/12

Thêm một sản phẩm `[TEST]` mã `TEST-2712B`, một danh mục và một thuộc tính `[TEST]`.

| Việc | Kết quả |
|---|---|
| Danh mục: thêm, trùng mã, bấm Lưu hai lần, sửa tên, xóa | Đạt; còn sản phẩm thì bị chặn xóa |
| Thuộc tính: thêm, trùng mã, thêm giá trị, giá trị trùng, đổi tên, xóa | Đạt; đang dùng thì bị chặn xóa |
| Thêm giá trị liên tiếp | **Lỗi:** lưu xong mất con trỏ, chữ đầu của giá trị sau bị mất |
| Đang bán, tồn đầu 3 và 2 | Đạt: một phiếu `NK-000040`, tồn 3 và 2, giá vốn 100.000đ; danh sách, XNK, màn Kho khớp nhau |
| Mất mạng khi lưu (giả lập ở trình duyệt) | Đạt: báo "Mất kết nối", chữ đã gõ còn nguyên |
| Máy chủ đã ghi phiếu nhưng mất câu trả lời | Đạt: máy tự gửi lại, vẫn một phiếu, tồn không nhân đôi |
| Trang tự tải lại (20 giây một lần) mà bị lỗi | **Lỗi:** form Thêm bị che khối thuộc tính và bảng màu, size; đọc mã và test thấy form Sửa bị gỡ cả form, mất chữ đang gõ |
| Form thêm, sửa ở khung 375 | Đạt: không tràn, nút Lưu luôn thấy |

Hai lỗi trên đã sửa, có test `taiLaiLoi.test.tsx`. Lên máy chủ 28/12 cùng bản `401e338f6`, thử lại trên CRM thật:

| Thử lại 28/12 | Kết quả |
|---|---|
| Form Sửa đang gõ dở, giả lập mở lại tab mà mọi lượt tải đều bị từ chối (429) | Đạt: chữ và bảng màu, size còn nguyên; bỏ giả lập, bấm Lưu được |
| Form Thêm, cùng cách thử | Đạt: khối Thuộc tính, Sản phẩm con còn nguyên |
| Gõ liền ba giá trị "Nút đồng", "Nút gỗ", "Nút bọc", chỉ bấm Enter | Đạt: đủ chữ, con trỏ vẫn ở ô nhập |

Đã dọn: xuất hết tồn bằng phiếu `XK-000041`, xóa sản phẩm, danh mục, thuộc tính `[TEST]`. Hai phiếu kho ở lại lịch sử.

Trong lúc thử, máy chủ có lúc báo "Bạn thao tác quá nhanh": mỗi tài khoản được 300 lượt gọi mỗi phút, cộng mọi tab và mọi máy
đang đăng nhập cùng tài khoản. Trang của lượt thử chỉ gọi khoảng 45 lượt mỗi phút; phần còn lại từ đâu chưa kiểm.

## Chưa kiểm

- Vai trò khác chủ shop: cổng máy chủ chỉ vào bằng tài khoản chủ.
- Điện thoại thật (mới thử khung 375 trong Chrome).
