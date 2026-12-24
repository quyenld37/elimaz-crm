# Plan phần Giao hàng

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Quy ước chung: `docs/plan/tong.md`.

**Chủ shop chốt 20/12:** Giao hàng không là module riêng. Gửi hãng và theo dõi vận đơn nằm trong Đơn hàng; tài khoản hãng nằm trong Cài đặt, như Nhanh. Menu hiện vẫn còn mục "Giao hàng", việc 1 sẽ gỡ.

## Tiến độ

- [x] 1. Gỡ mục Giao hàng khỏi menu, đưa từng màn về đúng chỗ (làm cùng việc 11 của `don-hang.md`)

**Để sau, đang khóa:**

- [ ] 2. Cần gọi lại
- [ ] 3. Cần xem, Đơn kẹt
- [ ] 4. Chờ duyệt gửi, Tự gửi hãng
- [ ] 5. Máy chủ ghi tiền một kiểu trong lý do giao hàng (không phải màn hình). Để sau vì `tong.md` chỉ cho làm việc 1 của tệp này, việc khóa thì không viết API; làm sớm hay không: xem mục Rà 24/12 ở cuối tệp

## Việc 1. Đưa từng màn về đúng chỗ

| Màn đang có trong CRM | Về đâu | Làm hay khóa |
|---|---|---|
| Gửi hãng, theo dõi vận đơn | Đơn hàng, việc 5 | Đã làm |
| Hãng hủy đơn | Đơn hàng, tab Cần xử lý → HVC hủy đơn | Đã làm |
| Đơn kẹt | Đơn hàng, tab Cần xử lý → Chuyển chậm | Khóa, việc 3 |
| Cần xem | Đơn hàng, tab Cần xử lý, tab con có khóa (`don-hang.md` việc 1) | Khóa, việc 3 |
| Cần gọi lại | Đơn hàng, tab Cần xử lý, tab con có khóa (`don-hang.md` việc 1) | Khóa, việc 2 |
| Chờ duyệt gửi | Đơn hàng, menu phụ (`don-hang.md` việc 11) | Khóa, việc 4 |
| Tự gửi hãng | Cài đặt → Đơn hàng và vận chuyển | Khóa, việc 4 |
| Tài khoản hãng | Cài đặt → Đơn hàng và vận chuyển | Làm, plan Cài đặt việc 3 |
| Giữ hàng quá hạn | Kho hàng | Khóa, plan Kho hàng việc 14 |

**Mở từ đâu, hiện gì:** theo bảng trên. **Bấm từng bước:** không có thao tác mới. **Khóa gì:** các dòng ghi Khóa. **Khi lỗi:** đường dẫn cũ dẫn về đúng chỗ mới, không ra trang trắng.
**API và cách kiểm:** không cần API; bấm từng đường dẫn cũ.

## Việc 2 (khóa, để sau). Cần gọi lại

Nhanh không có màn này; máy chủ CRM có sẵn.

**Mở từ đâu:** Đơn hàng → Cần xử lý. **Hiện gì:** đơn giao thất bại cần gọi khách, đơn quá hạn gọi đứng trước: ID, khách, SĐT, lý do hãng báo, hạn gọi, người nhận việc, các lần đã gọi.

**Bấm từng bước:** Gọi → ghi kết quả → đơn rời danh sách hoặc hẹn gọi lại. Ghi kết quả không tự báo hãng; muốn hoàn hàng thì làm ở đơn.

**Khóa gì:** không có. **Khi lỗi:** người khác vừa ghi → tải lại.

**API và cách kiểm:** `listCallbackTasks`, `recordCallbackOutcome`, `listCallbackTaskCalls`, `assignCallbackTask`. Kiểm: đơn thất bại ba lần, hai người cùng gọi.

## Việc 3 (khóa, để sau). Cần xem, Đơn kẹt

**Mở từ đâu:** Đơn hàng → Cần xử lý. **Hiện gì:** Đơn kẹt là vận đơn lâu không có cập nhật (số giờ đặt ở Cài đặt). Cần xem là chỗ hãng báo khác với CRM: lệch tiền thu hộ, lệch địa chỉ, chưa rõ đã gửi chưa.

**Bấm từng bước:** mở đơn → Kiểm tra với hãng → chọn cách xử lý, ghi chú → đóng việc.

**Khóa gì:** không có. **Khi lỗi:** chưa rõ hãng đã nhận chưa → không cho gửi lại, chỉ cho kiểm tra.

**API và cách kiểm:** `listStuckShipments`, `listShipmentsForReview`, `resolveShipmentAnomaly`. Các loại việc Cần xem đọc lại từ máy chủ khi viết màn.

## Việc 4 (khóa, để sau). Chờ duyệt gửi, Tự gửi hãng

Nhanh không có; máy chủ CRM có sẵn, **đang tắt**.

**Mở từ đâu:** Cài đặt → Đơn hàng và vận chuyển → Tự gửi hãng. **Hiện gì:** bật tắt; giờ làm việc, thời gian chờ trước khi gửi; các luật giữ đơn lại (khách hay hoàn, địa chỉ thiếu, hết hàng); báo cáo chạy thử so với nhân viên gửi tay. Đơn bị giữ vào Chờ duyệt gửi, kèm lý do.

**Bấm từng bước:** bật chạy thử (không gửi thật) → xem báo cáo vài ngày → chủ shop bật gửi thật.

**Khóa gì:** không có. **Khi lỗi:** hãng lỗi liên tiếp → máy tự ngắt và báo, có nút mở lại.

**API và cách kiểm:** `getAutoDispatchSettings`, `updateAutoDispatchSettings`, `getAutoDispatchShadowReport`, `getAutoDispatchBreakers`, `resetAutoDispatchBreaker`, `listDispatchReviews`. Bật gửi thật là tạo vận đơn thật: cần OK riêng.

## Việc 5 (để sau). Máy chủ ghi tiền một kiểu trong lý do giao hàng

Việc máy chủ, không có màn. Để sau theo `tong.md` (chỉ việc 1 của tệp này nằm trong đợt 1). Lấy từ đợt rà code 23/12. Chủ shop chốt 23/12: tiền trong CRM ghi `1.234.567đ`, số âm `−489.000đ`, số không `0đ`.

**Hiện tại:** `internal/modules/fulfillment/auto_dispatch_eval.go:812` `formatDong` in `1.250.000đ`. `internal/modules/fulfillment/internal/correction/correction.go:75` `VND` in `630.000 đ` (có dấu cách). Hai hàm cùng module, cùng việc.

- [ ] Sửa test trước, trong `correction_test.go`: `VND(630000)` → `"630.000đ"`, `VND(0)` → `"0đ"`, `VND(-489000)` → `"−489.000đ"`. Chạy, phải đỏ.
- [ ] Sửa `VND(n int64) string` cho ra đúng ba kết quả đó.
- [ ] Xóa `formatDong`; các chỗ gọi trong `auto_dispatch_eval.go` (9 dòng) đổi sang `correction.VND`. Sửa các test so chuỗi lý do cho khớp.
- [ ] Kiểm: `go test -race ./internal/modules/fulfillment/...`, rồi `scripts/agent/ci-task.sh` xanh.

**Được:** lý do tự gửi hãng và lý do sửa vận đơn ghi tiền cùng một kiểu, khớp giao diện. **Mất / rủi ro:** chữ lý do đổi `630.000 đ` thành `630.000đ`; số tiền không đổi. **Tốn:** khoảng 1 giờ kể cả lượt GitHub (ước, chưa đo). **Cách khác:** để nguyên; chỉ lệch một dấu cách.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Menu đang hiện "Giao hàng" và "Tiền COD" là mục riêng, bản 20/12 thì gộp | **Chủ shop 23/12:** gỡ mục Giao hàng, luồng làm giống Nhanh. Tiền COD: khóa lại đã (`tien-cod.md`) |

## Rà 24/12: đã chốt và còn chờ

Chỗ nào ở trên còn ghi "chờ quyết" thì đáp án nằm ở đây. Căn cứ ghi trong ngoặc: Nhanh (đã xem), luật (luật chủ shop đã chốt), kỹ thuật (phiên rà tự chốt, không đổi thứ chủ shop thấy).

**Đã chốt:**
- **Việc 5:** để sau, theo `tong.md` (luật: việc khóa thì không viết API).

**Còn chờ chủ shop:** không.
