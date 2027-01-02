# Plan phần Giao hàng

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Quy ước chung: `docs/plan/tong.md`.

**Chủ shop chốt 20/12:** Giao hàng không là module riêng. Gửi hãng và theo dõi vận đơn nằm trong Đơn hàng; tài khoản hãng nằm trong Cài đặt, như Nhanh. Menu hiện vẫn còn mục "Giao hàng", việc 1 sẽ gỡ.

## Tiến độ

- [x] 1. Gỡ mục Giao hàng khỏi menu, đưa từng màn về đúng chỗ (làm cùng việc 11 của `don-hang.md`)

**Để sau, đang khóa:**

- [x] 2. Cần gọi lại: đạt trên trang thật, chủ shop chốt giao diện 29/12
- [x] 3. Chuyển chậm (đơn kẹt): đạt trên trang thật, chủ shop chốt giao diện 29/12
- [ ] 3b. Cần xem: vẫn khóa
- [ ] 4. Chờ duyệt gửi, Tự gửi hãng
- [ ] 5. Máy chủ ghi tiền một kiểu trong lý do giao hàng (không phải màn hình). Để sau vì `tong.md` chỉ cho làm việc 1 của tệp này, việc khóa thì không viết API; làm sớm hay không: xem mục Rà 24/12 ở cuối tệp

## Việc 1. Đưa từng màn về đúng chỗ

| Màn đang có trong CRM | Về đâu | Làm hay khóa |
|---|---|---|
| Gửi hãng, theo dõi vận đơn | Đơn hàng, việc 5 | Đã làm |
| Hãng hủy đơn | Đơn hàng, tab Cần xử lý → HVC hủy đơn | Đã làm |
| Đơn kẹt | Đơn hàng, tab Cần xử lý → Chuyển chậm | Mở khóa 28/12, việc 3 |
| Cần xem | Đơn hàng, tab Cần xử lý, tab con có khóa (`don-hang.md` việc 1) | Khóa, việc 3b |
| Cần gọi lại | Đơn hàng, tab Cần xử lý, tab con (`don-hang.md` việc 1) | Mở khóa 28/12, việc 2 |
| Chờ duyệt gửi | Không còn trên menu (chủ shop 02/01/2027), hiện lại khi làm Tự gửi hãng | Để sau, việc 4 |
| Tự gửi hãng | Cài đặt → Đơn hàng và vận chuyển | Khóa, việc 4 |
| Tài khoản hãng | Cài đặt → Đơn hàng và vận chuyển | Làm, plan Cài đặt việc 3 |
| Giữ hàng quá hạn | Kho hàng | Khóa, plan Kho hàng việc 14 |

**Mở từ đâu, hiện gì:** theo bảng trên. **Bấm từng bước:** không có thao tác mới. **Khóa gì:** các dòng ghi Khóa. **Khi lỗi:** đường dẫn cũ dẫn về đúng chỗ mới, không ra trang trắng.
**API và cách kiểm:** không cần API; bấm từng đường dẫn cũ.

## Việc 2. Cần gọi lại

**Chủ shop duyệt 28/12/2026.** Nhanh không có danh sách gọi riêng: đơn giao thất bại nằm chung ở Cần xử lý, nhân viên tự nhớ đã gọi ai. Lịch sử đơn trên Nhanh cho thấy shop có làm việc này: hãng báo "Thất bại", sau đó đơn có "Yêu cầu phát tiếp" và chạy lại.

**Ví dụ:** SPX báo giao thất bại vì khách không nghe máy. Đơn vào Cần gọi lại, hạn gọi trong 24 giờ. Nhân viên gọi, khách hẹn chiều mai nhận. Nhân viên bấm Giao lại, CRM báo SPX giao tiếp, đơn rời danh sách.

**Mở từ đâu:** Đơn hàng → Cần xử lý → tab con **Cần gọi lại**, có số việc còn mở. Tab con Cần xử lý vẫn giữ như cũ.

**Hiện gì:**
- **Bộ lọc:** Chưa gọi, Đang hẹn, Đã xong; Việc của tôi; Quá hạn.
- **Bảng:** Đơn · Khách, tỉ lệ nhận hàng · Mã vận đơn · Lần thất bại thứ mấy, lý do hãng báo · Hạn gọi (quá hạn chữ đỏ, đứng trước) · Người nhận việc · nút Ghi kết quả.
- **Ngăn bên phải khi bấm Ghi kết quả:** SĐT (bấm là gọi trên điện thoại), sản phẩm, tiền thu hộ, địa chỉ, các lần đã gọi.

**Bấm từng bước:** Ghi kết quả → chọn một trong năm → ghi chú (tối đa 1.000 ký tự) → Lưu.

| Kết quả | Phải nhập | CRM làm gì |
|---|---|---|
| Không nghe máy | giờ gọi lại (không bắt buộc) | Giữ trong danh sách |
| Hẹn gọi lại | giờ gọi lại | Giữ trong danh sách, tới giờ nổi lên |
| Giao lại | không | Đóng việc, **báo hãng giao lại**. Hãng không nhận lệnh từ CRM thì ghi rõ "Tự báo hãng" |
| Giao lại, địa chỉ mới | địa chỉ mới | Đóng việc, gửi yêu cầu đổi địa chỉ sang hãng |
| Khách không nhận | không | Đóng việc. Hàng về thì làm tiếp ở 7c |

Giao việc cho người khác: bấm tên ở cột Người nhận việc. Đơn được giao thành công hay hoàn về thì việc tự đóng.

**Khóa gì:** không có. Hạn gọi dùng số mặc định 24 giờ sau khi thất bại; ô đổi số giờ để sau.

**Khi lỗi:** người khác vừa ghi → báo, tải lại, giữ chữ đang gõ. Việc đã đóng → không ghi được nữa. Lệnh giao lại bị hãng từ chối → hiện ở lịch trình đơn.

**Quyền:** hiện chỉ tài khoản chủ có `fulfillment.callbacks.work`. Đề xuất: ai sửa được đơn thì làm được.

**API và cách kiểm:** `listCallbackTasks`, `recordCallbackOutcome`, `listCallbackTaskCalls`, `assignCallbackTask`: đủ; SĐT, sản phẩm lấy từ `getOrder`. Kiểm: đủ 5 kết quả; đơn thất bại ba lần; hai người cùng ghi; quá hạn; người không có quyền. Lệnh giao lại thử trên SPX bản thử trước.

## Việc 3. Chuyển chậm (đơn kẹt)

**Chủ shop duyệt 28/12/2026.** Nhanh có tab con này, shop đang có đơn trong đó.

**Ví dụ:** đơn gửi đi 4 ngày, SPX không cập nhật gì. Đơn tự vào Chuyển chậm để nhân viên hỏi hãng, trước khi khách gọi hỏi.

**Mở từ đâu:** Đơn hàng → Cần xử lý → **Chuyển chậm**, có số đơn.

**Hiện gì:** Đơn · Hãng, tài khoản · Mã vận đơn · Trạng thái · Đứng yên bao lâu (lâu nhất đứng trước) · Lần hãng cập nhật gần nhất · Lỗi khi hỏi hãng, nếu có. Lọc theo trạng thái, tài khoản hãng.

Đứng yên quá số giờ này thì vào danh sách; máy kiểm mỗi giờ, hãng cập nhật lại thì tự ra:

| Trạng thái | Số giờ mặc định |
|---|---|
| Chờ thu gom | 48 |
| Đang chuyển | 72 |
| Thất bại | 24 |
| Đang hoàn | 168 |
| Chờ hủy | 24 |

**Bấm từng bước:** bấm đơn → chi tiết đơn → **Kiểm tra với hãng** (đã có) → hãng trả trạng thái mới thì đơn tự ra khỏi danh sách; vẫn đứng yên thì nhân viên gọi hãng, ghi chú vào đơn.

**Khóa gì:** đổi số giờ ở Cài đặt (máy chủ có, chưa có màn).

**Khi lỗi:** hỏi hãng không được → ghi lỗi ở dòng đó, thử lại được, không đổi trạng thái đơn.

**Quyền:** `fulfillment.read`, đi kèm Danh sách đơn; không phải thêm.

**API và cách kiểm:** `listStuckShipments`: đủ. Kiểm: 0 đơn; nhiều trang; đơn lỗi khi hỏi hãng; đơn vừa có cập nhật mới.

## Việc 3b (khóa, để sau). Cần xem

Chỗ hãng báo khác với CRM: lệch tiền thu hộ, lệch địa chỉ, chưa rõ đã gửi chưa. Để khóa tới khi chạy SPX thật và có ca thật. API có sẵn: `listShipmentsForReview`, `resolveShipmentAnomaly`. Chưa rõ hãng đã nhận chưa thì không cho gửi lại, chỉ cho kiểm tra.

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
