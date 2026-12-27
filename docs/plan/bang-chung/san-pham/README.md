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

## Chưa kiểm

- Vai trò khác chủ shop: cổng máy chủ chỉ vào bằng tài khoản chủ.
- Đổi sang Đang bán, nhập tồn đầu, thêm sửa xóa danh mục và thuộc tính, mất mạng khi lưu: chưa thử trên dữ liệu thật.
- Form thêm, sửa ở 375 trên máy chủ thật; điện thoại thật.
