# 20 kịch bản T1 (thử trên bản thử)

Nguồn: kế hoạch M7 Task 275 (M7-30), spec 06 mục 4. Mỗi kịch bản do người đúng vai trò chạy trên **bản thử** (staging), không phải production. Ghi kết quả vào `t1-ket-qua.md` (một dòng mỗi kịch bản); mục Đạt/Không đạt điền ở đó.

## Chuẩn bị bản thử

1. Database trống đã migrate, rồi chạy (CRM_ROLE=migrate, CRM_ENV khác production; production thoát mã 2, không ghi gì):

   ```
   crm seed-staging --tenant-name "ELIMAZ thử" --products 200 --variants-per-product 4 --customers 2000 --orders 300 --seed 42
   ```

2. Dữ liệu tạo ra: 200 mẫu (mã `TH00001`…), 800 biến thể có tồn 20–60 ở kho MAIN, 2000 khách với SĐT dải `09999xxxxx`, 300 đơn (nháp, mới, đã chốt, đang lấy hàng, đã đóng gói, đã hủy), kho `KHO2` trống để diễn tập mở sổ.
3. Nhân viên thử (miền `thu.elimaz.invalid`, chỉ để đặt quyền; đăng nhập thật dùng tài khoản của người thử): `chu@` (Chủ), `manager@`, `sale@`, `warehouse@`, `accountant@`.
4. Chưa có trong dữ liệu giả (cần đường hãng và kênh thật nên do người thử tạo trong các kịch bản 9–15): đơn Đang giao, Đã giao, Hoàn; ảnh sản phẩm.
5. Chạy lại lệnh trên tenant đã seed bị từ chối (tránh nhân đôi). Muốn làm lại: dùng database trống.

## Quy ước

- Mã ca (PQ01…) trỏ tới bảng ca kiểm của spec 06; "06 mục 6" là phần đường dự phòng.
- Kịch bản chỉ Đạt khi MỌI kết quả mong đợi đúng. Sai một ý: Không đạt, ghi ý nào sai vào Ghi chú.
- Sau mỗi kịch bản có đổi tồn hay tiền (5–6, 8–10, 13–18, 20) mở màn Kiểm tra sổ: đối chiếu tồn phải đạt, tổng sổ COD bằng 0.

## 1. Đăng nhập qua đường chính, thấy đúng Page và kho được giao

- **Vai trò chạy:** Bán hàng, Kho
- **Mã ca:** PQ01, PQ03
- **Các bước bấm:**
  1. Mở CRM, bấm Đăng nhập (Facebook), chọn tài khoản của nhân viên thử `sale@thu.elimaz.invalid` rồi `warehouse@thu.elimaz.invalid`.
  2. Mở danh sách Page và kho ở thanh trên.
- **Kết quả mong đợi:** Vào được Trang chủ. Người Bán hàng chỉ thấy các Page được giao; người Kho chỉ thấy kho được giao (KHO2 chỉ hiện khi được giao). Vùng không được giao không hiện và gõ thẳng địa chỉ bị chặn (403).
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 2. Đăng ký đăng nhập dự phòng: mật khẩu, mã trên điện thoại, lưu mã khôi phục

- **Vai trò chạy:** Bán hàng
- **Mã ca:** DN10
- **Các bước bấm:**
  1. Vào Tài khoản, bấm Đăng ký đăng nhập dự phòng.
  2. Đặt mật khẩu, quét mã QR bằng ứng dụng xác thực, nhập mã 6 số.
  3. Lưu bộ mã khôi phục hiện ra (chụp hoặc chép tay).
- **Kết quả mong đợi:** Hiện thông báo đã đăng ký; bộ mã khôi phục chỉ hiện đúng một lần; đăng ký xong chưa dùng được cho tới khi chủ shop bật đường riêng.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 3. Chủ shop bật đường riêng; nhân viên đăng nhập bằng mật khẩu và mã; tắt thì tên miền trả 404

- **Vai trò chạy:** Chủ, Bán hàng
- **Mã ca:** PQ10, DN06
- **Các bước bấm:**
  1. Chủ đặt thời hạn bật đường riêng (tối đa 24 giờ).
  2. Nhân viên mở tên miền riêng, nhập email, mật khẩu, mã 6 số.
  3. Chủ tắt đường riêng; nhân viên mở lại tên miền.
- **Kết quả mong đợi:** Khi bật: đăng nhập được và vào đúng quyền. Khi tắt: tên miền trả 404 (không trang đăng nhập), phiên cũ của đường riêng bị đóng.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 4. Mất điện thoại: dùng mã khôi phục; quản trị đặt lại và đăng ký lại

- **Vai trò chạy:** Bán hàng, Chủ
- **Mã ca:** DN03
- **Các bước bấm:**
  1. Nhân viên đăng nhập bằng mật khẩu + một mã khôi phục thay mã 6 số.
  2. Thử dùng lại đúng mã khôi phục đó.
  3. Chủ đặt lại bước hai cho nhân viên; nhân viên đăng ký lại.
- **Kết quả mong đợi:** Mã khôi phục dùng được đúng một lần, lần hai bị từ chối; sau khi đặt lại, bộ mã cũ vô hiệu và đăng ký mới hoạt động.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 5. Khách nhắn tin; trả lời; gửi ảnh

- **Vai trò chạy:** Bán hàng
- **Mã ca:** CH01, CH03, CH04
- **Các bước bấm:**
  1. Từ tài khoản Facebook thử nhắn vào Page thử.
  2. Mở Inbox, trả lời bằng chữ.
  3. Gửi một ảnh (dưới 5 MB) và một ảnh quá lớn.
- **Kết quả mong đợi:** Tin về Inbox trong vài giây; trả lời tới khách; ảnh hợp lệ gửi được; ảnh quá lớn bị từ chối với thông báo rõ.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 6. Chốt đơn trong khung chat

- **Vai trò chạy:** Bán hàng
- **Mã ca:** DH01, CH07
- **Các bước bấm:**
  1. Trong hội thoại ở kịch bản 5, bấm Tạo đơn.
  2. Chọn sản phẩm (mã `TH0000x`), số lượng, nhập địa chỉ, bấm Chốt.
- **Kết quả mong đợi:** Đơn tạo với đúng khách của hội thoại, trạng thái Đã chốt, tồn có thể bán giảm đúng số lượng; hội thoại hiện liên kết tới đơn.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 7. Đơn từ comment live: một chạm, xin địa chỉ, danh sách thiếu địa chỉ

- **Vai trò chạy:** Bán hàng
- **Mã ca:** LV03, LV04, LV05
- **Các bước bấm:**
  1. Mở buổi live thử, comment của khách có mã sản phẩm.
  2. Bấm một chạm tạo đơn từ comment.
  3. Với khách chưa có địa chỉ: bấm Xin địa chỉ; mở Danh sách thiếu địa chỉ.
- **Kết quả mong đợi:** Đơn nháp tạo từ comment, giữ hàng; tin xin địa chỉ gửi đi; khách còn thiếu địa chỉ nằm trong danh sách; hết hạn nháp thì nhả hàng.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 8. Đơn web (website thử)

- **Vai trò chạy:** Bán hàng
- **Mã ca:** WB01
- **Các bước bấm:**
  1. Trên website thử chọn sản phẩm, đặt hàng với SĐT trong dải `09999xxxxx`.
  2. Mở CRM, màn Đơn.
- **Kết quả mong đợi:** Đơn web xuất hiện với kênh Web, giá và phí ship đúng như trên website, tồn giảm đúng.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 9. In nhãn và đóng gói

- **Vai trò chạy:** Kho
- **Mã ca:** VC04
- **Các bước bấm:**
  1. Chọn các đơn Đã chốt, bấm In nhãn, rồi Đã lấy hàng, rồi Đã đóng gói.
  2. Bấm lại Đã lấy hàng cho một đơn đã đóng gói.
- **Kết quả mong đợi:** Nhãn in đúng thông tin; trạng thái đóng gói chỉ đi tới; bấm lại báo "đã ở trạng thái này", không lùi.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 10. Gửi hãng ở môi trường thử, so phí ba hãng

- **Vai trò chạy:** Bán hàng
- **Mã ca:** VC02, VC03
- **Các bước bấm:**
  1. Mở một đơn Đã chốt, bấm Gửi hãng, xem bảng phí ba hãng.
  2. Chọn hãng rẻ nhất, xác nhận.
- **Kết quả mong đợi:** Bảng phí hiện đủ ba hãng (hãng lỗi hiện báo lỗi riêng, không chặn hãng khác); tạo vận đơn thành công, có mã vận đơn.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 11. Hủy đơn chưa gửi hãng; hủy đơn đã gửi hãng

- **Vai trò chạy:** Bán hàng
- **Mã ca:** TD01, TD03
- **Các bước bấm:**
  1. Hủy một đơn Đã chốt chưa có vận đơn, chọn lý do.
  2. Hủy một đơn đã có vận đơn.
- **Kết quả mong đợi:** Đơn chưa gửi: hủy ngay, nhả hàng. Đơn đã gửi: sang Chờ hủy, hàng chưa nhả, tới khi hãng xác nhận hủy mới xong.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 12. Giao thất bại, gọi lại khách

- **Vai trò chạy:** Bán hàng
- **Mã ca:** VC07
- **Các bước bấm:**
  1. Trong môi trường hãng thử, đặt vận đơn sang Giao thất bại.
  2. Mở danh sách Giao thất bại, ghi kết quả cuộc gọi.
- **Kết quả mong đợi:** Vận đơn vào danh sách cần xử lý; ghi nhận cuộc gọi lưu vào lịch sử đơn; chọn giao lại thì vận đơn quay lại hành trình.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 13. Hàng hoàn về kho, kiểm hàng tốt và hỏng

- **Vai trò chạy:** Kho
- **Mã ca:** TD02, TD04
- **Các bước bấm:**
  1. Đặt vận đơn sang Hoàn về; mở Hàng hoàn.
  2. Nhận hàng, đánh dấu một món tốt, một món hỏng.
- **Kết quả mong đợi:** Món tốt cộng vào tồn có thể bán; món hỏng vào tồn hỏng, không bán được; sổ tồn đối chiếu đạt.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 14. Khách đổi size

- **Vai trò chạy:** Bán hàng
- **Mã ca:** TD06
- **Các bước bấm:**
  1. Từ đơn đã giao, bấm Đổi hàng, chọn size mới.
  2. Nhận hàng cũ về, gửi đơn đổi.
- **Kết quả mong đợi:** Tạo phiếu đổi và đơn thay thế liên kết; tồn size cũ tăng khi nhận về, size mới giảm; không thu thêm tiền nếu bằng giá.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 15. Khách trả một món, hoàn tiền

- **Vai trò chạy:** Bán hàng, Kế toán
- **Mã ca:** TD05
- **Các bước bấm:**
  1. Từ đơn đã giao nhiều món, tạo phiếu trả một món.
  2. Kế toán ghi nhận hoàn tiền.
- **Kết quả mong đợi:** Chỉ món được trả nhập kho; nghĩa vụ hoàn tiền đúng số; sau khi ghi nhận hoàn tiền thì hết khỏi danh sách chờ.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 16. Đối soát COD từ bảng kê thử

- **Vai trò chạy:** Kế toán
- **Mã ca:** TI02, TI05
- **Các bước bấm:**
  1. Nhập bảng kê COD thử của hãng.
  2. Xác nhận các dòng khớp; xử lý dòng lệch.
- **Kết quả mong đợi:** Dòng khớp tự ghép đúng vận đơn; dòng lệch hiện riêng với số chênh; tổng sổ COD sau xác nhận bằng 0.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 17. Nhập hàng, kiểm kho khi có hàng đang giao

- **Vai trò chạy:** Kho
- **Mã ca:** KH03, KH05
- **Các bước bấm:**
  1. Tạo phiếu nhập hàng và đăng.
  2. Mở một đợt kiểm kho khi có đơn Đã chốt đang giữ hàng; đếm, đăng.
- **Kết quả mong đợi:** Nhập đúng số; kiểm kho tính đúng với hàng đang giữ/đang giao (không coi là mất); lệch (nếu có) hiện rõ trước khi đăng.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 18. Kiểm kho mở sổ trên kho trống, đăng, kiểm lại

- **Vai trò chạy:** Kho, Chủ
- **Mã ca:** MO02
- **Các bước bấm:**
  1. Chọn kho `KHO2` (đang trống); tạo đợt Kiểm kho mở sổ.
  2. Đếm vài mã bằng quét hay nhập, đăng.
  3. Kiểm lại cùng mã lần hai.
- **Kết quả mong đợi:** Đăng xong tồn KHO2 bằng đúng số đếm; lần kiểm lại chỉ ghi chênh lệch; mở sổ không đổi tồn của kho MAIN.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 19. CRM "ngừng": ghi 3 đơn vào bảng tính dự phòng, nhập lại, không trùng

- **Vai trò chạy:** Bán hàng
- **Mã ca:** 06 mục 6
- **Các bước bấm:**
  1. Tải bảng tính dự phòng trước. Giả lập CRM ngừng: ghi 3 đơn vào bảng tính.
  2. Khi CRM chạy lại, nhập tệp bảng tính.
  3. Nhập lần hai cùng tệp.
- **Kết quả mong đợi:** 3 đơn vào CRM đúng nội dung; nhập lần hai báo trùng và không tạo thêm đơn nào.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………

## 20. Nhập hàng hoàn của đơn cũ bằng mã tham chiếu; nhập lại cùng mã bị chặn

- **Vai trò chạy:** Kho, Chủ
- **Mã ca:** MO08
- **Các bước bấm:**
  1. Chọn Hàng hoàn của đơn cũ; nhập mã tham chiếu của đơn từ hệ thống cũ và các món.
  2. Nhập lại cùng mã tham chiếu.
- **Kết quả mong đợi:** Lần đầu: hàng vào tồn đúng số, gắn mã tham chiếu. Lần hai bị chặn với thông báo "mã tham chiếu đã nhập", tồn không đổi.
- **Kết quả:** ☐ Đạt  ☐ Không đạt
- **Người chạy:** ………… **Ngày:** ………… **Ghi chú:** …………
