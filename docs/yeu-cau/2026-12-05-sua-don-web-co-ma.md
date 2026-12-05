# Yêu cầu chức năng — Sửa đơn web có mã giảm giá không được giảm thừa

Chạy thử quy trình 7 bước (chủ shop 05/12/2026). Lỗi 1 "phải sửa" của đợt soát 05/12: khi nhân viên sửa một đơn web
có mã giảm giá, các dòng thuộc chiến dịch **không cho áp mã** bị tính chung vào phần được giảm, nên khách được giảm thừa
và tiền hoàn khi trả hàng bị lệch. Lúc **tạo** đơn thì đúng; chỉ lúc **sửa** đơn là sai (`internal/modules/order/edit.go`
không xét chiến dịch web).

## Phần chủ shop điền (agent điền nháp, chủ shop sửa nếu sai)

**Mục tiêu:** nhân viên sửa đơn web có mã giảm giá thì mã vẫn chỉ giảm trên những món được áp mã, đúng như lúc khách đặt.

**Ai dùng, ở màn nào:** nhân viên bán hàng, màn Lên đơn → mở đơn web → Sửa đơn (đổi số lượng, thêm/bớt món, đổi mã).

**Các ca.** Chung cho mọi ca: áo A giá 500.000đ thuộc chiến dịch sale 30% **không cho áp mã** (còn 350.000đ); quần B
giá 200.000đ không sale; mã GIAM10 giảm 10%. Lúc khách đặt (A×1, B×1): mã giảm 20.000đ (10% của 200.000đ), tổng 530.000đ.

| # | Loại | Tình huống | Kết quả mong muốn |
|---|---|---|---|
| 1 | Thường | Nhân viên đổi B từ 1 lên 2 | Mã giảm 40.000đ (không phải 75.000đ); tổng 710.000đ |
| 2 | Thường | Nhân viên thêm món C 300.000đ không sale | Mã giảm 50.000đ (10% của B 200.000 + C 300.000); tổng 800.000đ |
| 3 | Thường | Nhân viên đổi số lượng A lên 2 | Mã vẫn giảm 20.000đ; tổng 880.000đ |
| 4 | Khó | Mã có giảm tối đa 30.000đ; B lên 2 | Mã giảm 30.000đ (chạm trần, không phải 40.000đ) |
| 5 | Khó | Sau lần sửa ở ca 1, khách trả lại áo A | Hoàn 350.000đ cho A (A không gánh phần nào của mã) |
| 6 | Khó | Sau lần sửa ở ca 1, khách trả lại 1 quần B | Hoàn 180.000đ (200.000 − 20.000 phần mã của 1 quần) |
| 7 | Khó | Nhân viên áp mã GIAM10 cho đơn web lúc sửa (đơn đặt không có mã) | Mã chỉ giảm trên B: 20.000đ |
| 8 | Lỗi / bị chặn | Nhân viên bỏ B, đơn chỉ còn A | Xem câu hỏi 2 |
| 9 | Không đổi | Đơn web không có dòng cấm mã, hoặc đơn tạo tay | Tính như hiện nay (mã trên toàn bộ tạm tính) |

**Không làm:** không đổi cách tính giảm của chiến dịch; không đổi màn hình; không đổi luật mã (hết hạn, hết lượt, gắn
SĐT); không sửa lại các đơn cũ đã lệch (nếu có, báo danh sách để chủ shop xem).

**Bấm thử trên crm-thu:** tạo đơn web thử theo đúng dữ liệu chung ở trên (chiến dịch sale cấm mã + mã GIAM10) → mở đơn ở
màn Lên đơn → Sửa, đổi quần lên 2 → thấy "Mã giảm 40.000đ", tổng 710.000đ.

## Phần agent điền, chủ shop duyệt trước khi code

**Câu hỏi cho chủ shop:**

1. Nếu sau khi khách đặt, chiến dịch được đổi sang "cho áp mã" (hoặc ngược lại), lúc sửa đơn tính theo cài đặt **lúc
   khách đặt** hay **hiện tại**? Đề xuất: lúc khách đặt, vì giá khách đã thấy và đã đồng ý là giá lúc đặt.
2. Ca 8: sửa xong mà không còn món nào được áp mã thì sao? Đề xuất: **gỡ mã và trả lại lượt dùng** cho khách, đơn hiện
   "đã gỡ mã vì không còn món được áp".
3. Đơn web đã tạo trước bản sửa này: đánh dấu dòng cấm mã theo cài đặt **hiện tại** của chiến dịch (gần đúng, vì không
   lưu cài đặt lúc đặt). Đồng ý không?

**Kế hoạch:**

- **Phương án A (đề xuất):** lúc tạo đơn web, ghi lên từng dòng một cờ "không áp mã" (thêm một cột vào bảng dòng đơn,
  migration chỉ thêm cột, đơn cũ điền theo câu hỏi 3). Lúc sửa đơn, tính phần được áp mã và chia phần giảm về từng dòng
  bằng **đúng hai hàm** mà lúc tạo đơn đang dùng (`couponBases`, `pricing.Allocate`), nên tạo và sửa không thể lệch nhau.
  - Được: đúng mọi ca 1–9; dùng lại code sẵn có; tiền hoàn khi trả hàng đúng.
  - Mất / rủi ro: thêm 1 migration; chạm vùng tiền nên phải đủ thủ tục và chạy đủ bộ test tiền.
  - Tốn: khoảng 60–100 dòng code + 9 test, một phiên.
- **Phương án B:** chặn sửa mọi đơn web có dòng cấm mã khi lần sửa làm đổi phần mã (báo "hủy và tạo lại đơn").
  - Được: khoảng 20 dòng, nhanh.
  - Mất: nhân viên không sửa được những đơn đó, phải hủy rồi tạo lại.
- **Không làm gì:** mỗi lần sửa đơn web có mã trong mùa sale có thể giảm thừa, ví dụ 35.000đ ở ca 1.

**Chủ shop duyệt:** OK 05/12/2026 — đồng ý cả 3 đề xuất ở "Câu hỏi" (tính theo lúc khách đặt; không còn món được áp thì gỡ mã, trả lượt; đơn cũ theo cài đặt hiện tại của chiến dịch), chọn phương án A.

## Quyết định (mỗi điểm quyết định một dòng; chủ shop chốt 06/12/2026)

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn (một lần / mỗi lần; ước ghi "ước") | Cách khác |
|---|---|---|---|---|---|
| 06/12 | Cờ lưu thành cột `no_coupon` trên dòng đơn, ghi cùng lúc ghi chiến dịch lên dòng đơn web | Sửa đơn biết dòng nào cấm mã theo đúng lúc khách đặt (câu hỏi 1); một chỗ ghi duy nhất | Thêm 1 cột; mọi tệp mã sinh của sqlc đổi theo (chỉ thêm trường) | Một lần: 1 migration, 2 câu SQL. Mỗi lần: không đáng kể | Đọc cài đặt chiến dịch hiện tại lúc sửa: không cần cột, nhưng sai khi chiến dịch đổi sau lúc đặt (trái câu hỏi 1) |
| 06/12 | Cờ chỉ đọc lúc sửa đơn web, bằng một câu riêng; câu đọc đơn chung không đổi | Test dựng lược đồ cũ (vd `TestReturnItemsQty_BackfillM2`) vẫn chạy; đơn tay không tốn thêm câu nào | Thêm 1 câu SQL (đơn web: 1 lượt đọc mỗi lần sửa) | Một lần: nhỏ. Mỗi lần sửa đơn web: 1 câu đọc theo chỉ mục đơn | Đọc cờ trong câu đọc đơn chung: gọn hơn nhưng làm đỏ test lược đồ cũ (đã thử, đỏ) |
| 06/12 | Đơn cũ điền theo cài đặt hiện tại, đọc qua view công bố `promotion.web_campaigns_v` | Đúng luật "module chỉ đọc view của module khác"; đã có test chạy lại đoạn điền | Dòng của chiến dịch **đã xóa** không được đánh dấu (view bỏ chiến dịch đã xóa): sửa các đơn đó vẫn tính như cũ | Một lần: chạy khi migrate, ước dưới 1 giây với số đơn hiện nay (chưa đo trên máy chủ) | Đọc thẳng bảng chiến dịch: phủ cả chiến dịch đã xóa nhưng phạm luật migration |
| 06/12 | Nền mã khi sửa tính sau giảm cấp đơn (nếu nhân viên thêm giảm cấp đơn cho đơn web) rồi chia mã bằng `couponBases` + `pricing.Allocate` | Không có giảm cấp đơn (mọi đơn web lúc đặt) thì trùng hệ lúc tạo; có thì không làm mất phần giảm cấp đơn đã chia về dòng | Thêm 4 dòng code | Một lần: nhỏ. Mỗi lần: không đáng kể | Lấy đúng nền như lúc tạo (trước giảm cấp đơn): sai tiền hoàn khi đơn web có thêm giảm cấp đơn |
| 06/12 | Ca 8: gỡ mã thì ghi một ghi chú đơn "Đã gỡ mã … vì không còn món được áp mã" | Nhân viên thấy lý do ngay trong lịch sử đơn, không đổi màn hình | Thêm 1 ghi chú mỗi lần gỡ | Không đáng kể | Không ghi gì: tiền đúng nhưng nhân viên không biết vì sao mã mất |

## Kết quả (agent điền khi xong)

| Ca | Test | Kết quả |
|---|---|---|
| 1 | TestEditWebCoupon_Ca1_MoreB | Đạt: mã 40.000, tổng 710.000 (trước bản sửa: 75.000) |
| 2 | TestEditWebCoupon_Ca2_AddC | Đạt: mã 50.000, tổng 800.000 (trước: 85.000) |
| 3 | TestEditWebCoupon_Ca3_MoreA | Đạt: mã 20.000, tổng 880.000 khi giảm của A là 300.000 (trước: 90.000) |
| 4 | TestEditWebCoupon_Ca4_Cap | Đạt: mã 30.000 (chạm trần), A không gánh phần nào |
| 5 | TestEditWebCoupon_Ca5_ReturnA | Đạt: hoàn 350.000 (trước: 315.000) |
| 6 | TestEditWebCoupon_Ca6_ReturnOneB | Đạt: hoàn 180.000 |
| 7 | TestEditWebCoupon_Ca7_AddCode | Đạt: mã 20.000 (trước: 55.000) |
| 8 | TestEditWebCoupon_Ca8_OnlyA | Đạt: gỡ mã, trả lượt dùng, đơn có ghi chú "Đã gỡ mã GIAM10 vì không còn món được áp mã" |
| 9 | TestEditWebCoupon_Ca9_NoBlockedLines; TestEdit_Coupon (đơn tay) | Đạt: tính như cũ |
| Đơn cũ (câu hỏi 3) | TestEditWebCoupon_BackfillOldOrders | Đạt: dòng chiến dịch cấm mã được đánh dấu, sửa xong tính đúng như ca 1 |
