# Nghiệm thu trọn luồng web, CRM, SPX thử · đêm 29 sang 30/12/2026

Thử trên `web.elimaz.com.vn` (bản 8706650) và `crm.elimaz.com.vn` (bản 37c2edf10, từ 0h15 là 07ec2e248).
Đơn thử mang tên `[TEST-E2E 3012]`. "Tự giao" là tài khoản "TEST Tự giao": cùng máy trạng thái với SPX, dùng vì SPX thử
chỉ có Chờ lấy và Đã hủy.

## Ca đã thử trên trang thật

| Nhóm | Ca | Đơn | Kết quả |
|---|---|---|---|
| Đặt hàng | Máy tính, bấm Đặt hàng hai lần | DH80225431 | Đạt, một đơn |
| Đặt hàng | iPhone, mã giảm giá, link CTV | DH98578627 | Đạt, 608.000đ |
| Đặt hàng | Ba khách tranh món cuối | DH00673194 | Đạt, đúng một đơn |
| Đặt hàng | Shop tạm dừng nhận đơn web | | Đạt, có câu báo |
| Đặt hàng | Dùng lại mã đã hết lượt | | **Lỗi**, web đã sửa, chưa đưa lên |
| Flash sale | 2 suất, 3 khách | DH69112458, DH12134504 | Đạt, khách thứ ba báo hết suất |
| Flash sale | Khách tra cứu đơn flash | DH69112458 | **Lỗi**, web đã sửa, chưa đưa lên |
| SPX thử | Tạo vận đơn, phí, nhãn, đổi địa chỉ | DH80225431 | Đạt |
| SPX thử | Phí theo vùng, TP.HCM | DH90290051 | Đạt, 50.000đ, bằng phí SPX |
| SPX thử | Hủy vận đơn, hủy đơn | DH98578627, DH90290051 | Đạt |
| Giao | Giao xong, COD, khách trả hàng | DH46717268 | Đạt |
| Giao | Có cọc, COD còn lại | DH66415901 | Đạt |
| Giao | Thất bại, hoàn, kho nhận thiếu | DH37599744, DH84993425 | Đạt |
| Giao | Giao một phần | DH49841479, DH80056255 | Đạt |
| Đổi trả | Đổi hàng tại CRM | DH45351936, DH20520062 | Đạt |
| Đổi trả | Khách yêu cầu đổi từ web, kèm ảnh | DH05584866 | Đạt tới lúc tạo đơn thay |
| Hủy | Khách hủy đơn chưa xác nhận | DH98061003 | Đạt, hủy ngay |
| Hủy | Khách xin hủy khi đơn đã ở SPX | DH90290051 | Đạt, chờ nhân viên |
| Hủy | Hủy đơn trả trước, mở lại, hủy lại | DH25804369 | Đạt, một khoản hoàn |
| CTV | Khách gõ mã, giao một phần | DH80056255 | Đạt, chỉ tính món khách nhận |
| CTV | Lượt bấm link từ máy tự động | DH02087185 | Đạt, không tính hoa hồng |

Đối chiếu sổ sau khi thử: 0 đơn sai tổng tiền, 0 đơn sai giảm giá, 0 dòng tồn âm, 0 vận đơn lệch COD với đơn, 0 mã giảm giá
lệch số lượt, 0 hoa hồng tính sai.

## Chưa thử được

- SPX thật: lấy hàng, giao, hoàn. SPX thử không có các bước này. Test tự động dùng SPX giả đã phủ.
- In nhãn ra giấy, điện thoại thật.

## Giới hạn đã biết

- SPX báo mất hoặc hỏng hàng: đơn vào Cần xử lý nhưng chưa có cách khép; hàng treo ở "đang giao".
- Màn đơn chưa có nút ghi giao một phần, và chưa có nút ghi kết quả đơn tự giao. Máy chủ đã có API.

## Cập nhật sau khi lên bản mới (30/12/2026, 11h45)

CRM `b627b20b5`, web `5aab37e`. Thử trên trang thật:

| Ca | Kết quả |
|---|---|
| Đơn web thường, nhân viên sửa 1 thành 2 món, gửi SPX thử (DH11756226) | ✅ COD 658.000; web hiện đúng 2 món, 658.000, mã SPX |
| Đơn web có mã, giao xong (DH13894938) | ✅ 358.671; web hiện "Giảm giá", "Đã thanh toán khi nhận hàng" |
| Mã bị tắt đúng lúc khách bấm đặt (DH84256268) | ✅ web bỏ mã, báo lý do, bấm lại đặt được 359.000 |
| Flash sale (DH32291665) | ✅ 229.000; khách mua lần hai bị chặn; tra cứu được; hủy thì trả lại suất |
| Hủy ba đơn đã ở SPX thử | ✅ vận đơn hủy, tồn nhả đúng |
| Khách trả trước, giao một phần (DH42813235) | ✅ một khoản hoàn 329.000, kho nhận hàng không mở trùng |
| Hủy đơn SPX có cọc (DH88290941) | ✅ một khoản hoàn cọc 100.000 |

Chỉ có test tự động, chưa dựng được trên trang thật: SPX từ chối hủy vì đã lấy hàng; trang "Đơn chưa được đặt".

Còn hở: đơn SPX báo mất hoặc hỏng chưa có cách khép; tin báo CRM từ chối đơn chưa cho biết khách nào.
