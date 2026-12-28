# Đơn hàng: bằng chứng phần màn hình còn lại (24/12/2026)

Chụp và đi thử trên **màn giả** (`npm run dev:gia`), khách và SĐT bịa. Ảnh chụp bằng trình duyệt tự động ở 1512×900 và
375×812. Mỗi ảnh có hai bản: `…-1512.png` và `…-375.png`. **Chủ shop chưa chốt.**

## Kết quả kiểm

- `npx tsc --noEmit -p .`: không lỗi.
- `npx eslint .`: không lỗi.
- `npx vitest run src qa`: 884 ca qua, 0 hỏng (91 tệp).

## Đã sửa khi đi thử

| Sửa | Trước đó |
|---|---|
| Phiếu trả: ghi hoàn tiền lỗi thì còn nút **Ghi lại hoàn tiền** (test `ReturnForm.test.tsx`) | Hộp tự dựng lại, mất nút, không còn chỗ ghi khoản hoàn |
| Xóa đơn vừa bị người khác sửa: đọc lại đơn, bấm lại thì xóa được | Báo "Đã tải bản mới" nhưng không tải |
| Món hết hàng thêm được vào đơn và lưu được (bán âm, chủ shop 23/12) | Mờ trong ô tìm; lưu thì báo "Đã hết hàng" |
| Lịch trình và hành trình ghi "Đã hoàn", đúng tên Nhanh | "Đã hoàn về kho" |

**Bán âm mới có ở màn.** Máy chủ thật vẫn từ chối bán quá tồn (`don-hang.md` việc 9). Phần đó phải xong trước khi nối
API, không thì bấm Lưu đơn hết hàng sẽ báo "Không đủ hàng".

## Ảnh

| Ảnh (`-1512`, `-375`) | Việc | Đã kiểm gì |
|---|---|---|
| `11-menu-don-hang` | 11 | Menu Đơn hàng: Danh sách đơn, Trả hàng, Lịch sử sửa xóa bấm được; 8 mục còn lại có khóa. Không còn mục Giao hàng |
| `11-menu-kenh-ban` | 11 | Kênh bán mở ra hai nhóm Cửa hàng, Sàn TMĐT, khóa hết |
| `2-menu-don-moi` | 2 | Menu đơn Mới: có Xóa, Tạo phiếu trả hàng, Copy đơn hàng |
| `2-menu-don-dang-chuyen` | 2 | Đơn Đang chuyển: không có Xóa; có Báo hãng hủy, Tạo phiếu trả hàng |
| `2-menu-don-huy-con-ma-van-don` | 2 | Đơn HVC hủy còn mã vận đơn: không có Xóa, Sửa, Xác nhận |
| `3-mon-het-hang` | 3 | Món tồn 0 đã nằm trong đơn, số tồn màu đỏ, nút Lưu bấm được |
| `7a-hop-huy-don` | 7a | Kiểu hủy (Khách hủy, Hết hàng), lý do theo danh sách Nhanh; chưa chọn lý do thì nút Hủy đơn mờ |
| `7d-form-tra-don-chua-giao-xong` | 7d | Đơn Đang chuyển vẫn mở được phiếu trả; có dòng "Đơn gốc chưa giao xong" |
| `7d-danh-sach-co-don-tra` | 7d | Đơn trả DT nằm đầu danh sách: tiền thu âm, "Từ đơn hàng …" |
| `7d-hoan-tien-loi` | 7d | Phiếu đã lưu, ghi hoàn tiền lỗi: còn nút Ghi lại hoàn tiền |
| `7e-hop-xoa` | 7e | Hộp "Bạn có chắc chắn muốn xóa?", không hỏi lý do |
| `7e-lich-su-trong` | 7e | Chưa xóa đơn nào |
| `7e-lich-su-co-dong` | 7e | Hai đơn vừa xóa (Mới, Khách hủy), mới nhất ở trên |
| `10-lich-trinh` | 10 | Mốc nối bằng đường kẻ, mới nhất ở trên, có link "Xem hành trình đơn" |
| `10-hanh-trinh-nhieu-chang` | 10 | Đơn Đã hoàn: 5 chặng, SĐT che giữa |
| `10-hanh-trinh-0-chang` | 10 | "Hãng chưa cập nhật hành trình" |

## Đường đã đi thử, cả 1512 và 375

1. Thêm đơn 2 món → gửi SPX → hãng lấy hàng → Đang chuyển → Thành công → trả 1 món, phiếu trả Thành công. In nhãn:
   kiểm nội dung bản in ở 1512 (gọi lệnh in, không ra giấy).
2. Thêm đơn → sửa địa chỉ → hủy → mở lại → gửi SPX. Lịch trình ghi đủ từng bước.
3. Đơn Thất bại → Đang hoàn → Xác nhận hoàn → Nhận hàng hoàn → Đã hoàn.

Thêm: xóa đơn Mới và đơn Khách hủy (bấm đúp: một dòng lịch sử); Copy đơn; hủy kiểu Hết hàng; trả hàng đơn Đang
chuyển; báo hãng hủy (1 đơn, ở 375); hành trình đơn chưa gửi, Đang chuyển, Đã hoàn, Chờ thu gom; lọc theo mã vận đơn
(1 đơn) và theo sản phẩm (33/33).

## Ca lỗi

Cột "Bề rộng" ghi nơi đã bấm thử. Lỗi mạng và lỗi máy chủ được giả bằng cách chặn yêu cầu trong trình duyệt.

| Ca | Kết quả | Bề rộng |
|---|---|---|
| Mất mạng lúc Xóa: nút khóa khi đang ghi | Đúng | 1512, 375 |
| Mất mạng lúc Xóa, hủy đơn, lưu phiếu trả, lưu đơn copy | Gửi lại cùng khóa, bấm lại thì xong, không mất chữ đã gõ | 1512 |
| Máy chủ đã xóa nhưng mất câu trả lời | Một dòng lịch sử (phần máy chủ nhớ khóa là giả) | 1512 |
| Xóa bị từ chối (422), thiếu quyền (403), lỗi máy chủ (500) | Đúng câu báo | 1512 |
| Xóa gặp xung đột phiên bản | Đọc lại đơn, bấm lại thì xóa | 1512, 375 |
| Người không có quyền xóa | Không thấy mục Xóa | 1512 |
| Hủy đơn gặp xung đột phiên bản | Đọc lại đơn | 1512 |
| Tải lỗi ở Lịch sử sửa xóa, hành trình | Có Thử lại | 1512 |
| Hành trình hai trang; đơn không còn | Đủ hai trang; "Không tìm thấy đơn" | 1512 |
| Hãng từ chối hủy | Đơn về Đang chuyển; khi chờ thì khóa Sửa, Hủy, Xóa | 1512 |
| Trả quá số, phí lớn hơn tiền hàng | Chặn lưu | 1512 |
| Tạo phiếu trả rồi ghi hoàn tiền lỗi | Còn nút ghi lại, chỉ một phiếu | 1512, 375 |
| Nhận hàng trả rồi ghi hoàn tiền lỗi | Còn nút ghi lại | 1512 |

## Chưa kiểm

- In ra giấy. Lấy điện thoại quét thử mã vạch **in trên phiếu gửi** (không phải màn đóng gói bằng quét mã, màn đó còn
  khóa).
- Gửi SPX thật.
- ~~Mọi thứ chạy với máy chủ thật.~~ Đã thử 28/12, xem cuối tệp.
- Hành trình của đơn gửi lại hãng lần hai: trên màn giả không đi tới được. Mới kiểm là popup chỉ đọc chặng của vận đơn
  hiện tại.

## Ghi lại cho bước nối API

- Máy chủ phải cho bán âm ở đơn nhân viên lên (việc 9) trước khi nối.
- Mở lại đơn thiếu hàng: plan yêu cầu ghi món nào thiếu bao nhiêu; màn chưa có, làm cùng việc 9.
- Đơn chưa rõ hãng đã nhận: chi tiết ghi "Chưa rõ hãng đã nhận", danh sách ghi "Đang gửi hãng" vì dữ liệu danh sách
  không có `createState`. API danh sách cần trả thêm trường này.
- Xóa đơn đang mở bằng đường link: màn đọc lại đơn vừa xóa, máy chủ trả 404 (chỉ thấy trong console trình duyệt).

# Nghiệm thu trên máy chủ thật (28/12/2026)

Bấm trên `crm.elimaz.com.vn`, tài khoản chủ, Chrome, cỡ 1512. Chủ shop OK tạo đơn thử với sản phẩm "TEST Báo cáo", khách
`[TEST] Nghiệm thu`.

| Việc | Kết quả |
|---|---|
| Danh sách: số ở các tab, lọc trạng thái, mã vận đơn, tìm tên không dấu, Cột, Lọc thêm | Đạt |
| Chi tiết, Lịch trình, hành trình giao hàng | Đạt; SĐT dạng +84 bị hiện sai đầu số (lỗi 1) |
| Lưu form trống | Đạt: báo đỏ từng ô |
| Thêm đơn 2 món, sửa giá, giảm dòng 10%, giảm cả đơn 20.000đ | Đạt: thu khách 660.000đ |
| Bấm Lưu hai lần liền | Đạt: một đơn |
| Chọn gợi ý bằng Enter ở ô xã, ô sản phẩm | **Lỗi 2** |
| Sửa địa chỉ, hủy (đủ 9 lý do), mở lại, Copy đơn, thoát khi chưa lưu | Đạt |
| In A4 (đọc nội dung bản in) | Đạt: đơn sang Đang đóng gói |
| Xác nhận từ thanh chọn nhiều đơn | Đạt |
| Phiếu trả: trả 3 khi mua 2 | Đạt: chặn lưu |
| Phiếu trả 1 trong 2 cái, phí 10.000đ | Đạt: cần trả 290.000đ, có đơn trả riêng |
| Nhận hàng trả, trả tiền mặt | Đạt: đơn trả sang Thành công, khoản hoàn 290.000đ ghi đã trả |
| Tồn sau khi thêm, xóa đơn, nhận hàng trả | Đạt: có thể bán của size S 24 → 23 → 24, nhận trả 1 cái thành 25 |
| Xóa đơn, Lịch sử sửa xóa | Đạt |
| Khung 375: danh sách, chi tiết, form thêm, Trả hàng, Lịch sử sửa xóa | Đạt: không cuộn ngang |

## Lỗi đã sửa (28/12, đã lên máy chủ 03:10)

1. Popup hành trình hiện "8490 ••• 000" với số lưu dạng +84. Nay hiện "0900 ••• 000".
2. Ô gợi ý lấy từ máy chủ: danh sách vừa đổi thì Enter không chọn được dòng nào. Sửa ở `Suggest`.
3. Tìm ra khi đọc mã: gõ tiếp rồi Enter ngay thì có thể chọn sản phẩm của chữ gõ trước đó. Sửa ở ô tìm sản phẩm, tìm
   khách theo SĐT, tìm đơn khách trả.

Test: `Suggest.test.tsx`, `VariantSearch.test.tsx`, `format.test.ts`.

Thử lại trên máy chủ thật (28/12, 12:55, bản `e9a151fab`, Chrome, cỡ 1512):

| Việc | Kết quả |
|---|---|
| Enter chọn tỉnh, xã, sản phẩm sau khi gõ | Đạt |
| Popup hành trình DH14600762 | Đạt: "0900 ••• 000" |
| Lên đơn cho khách chưa có địa chỉ (PR 243), mở form mới chọn lại khách | Đạt: địa chỉ, tỉnh, xã có sẵn |
| Bảng giá vận chuyển của đơn mới | SPX báo cước 50.000đ; hãng giả vẫn chưa khớp địa giới. Không bấm gửi |

Lỗi 3 (gõ tiếp rồi Enter ngay) chỉ kiểm bằng unit test. Đơn thử DH81222510 đã xóa; khách KH000090 nay có một địa chỉ. Lúc
thử bấm nhầm Xác nhận ở đơn thử DH96270032 của lượt khác: Mới → Đã xác nhận, chưa gửi hãng.

## Chưa kiểm trên máy chủ thật

- **Gửi hãng.** Không đơn mới nào gửi được: 34/34 tỉnh chưa ghép mã hãng giả, 33/34 chưa ghép mã SPX, màn báo "Địa chỉ
  chưa khớp địa giới của hãng". Phần SPX nằm ở pull request 219. Luồng gửi hãng mới đạt ở lượt chạy GitHub 27/12 với
  hãng giả (25/25 bước).
- SPX thật: xem lượt 2 ở cuối tệp.
- Vai trò khác chủ shop, điện thoại thật, in ra giấy.

## Còn lại trên máy chủ sau khi thử

Đơn thử DH15858105, DH99822623 đã xóa. Ở lại: đơn trả DH75763378, phiếu trả TH0000016, khách KH000090; size S của sản
phẩm thử dư 1 cái do phiếu trả nhập vào.

# Nghiệm thu lượt 2: SPX (28/12/2026, bản `cec48dc58`)

Bấm trên `crm.elimaz.com.vn`, tài khoản chủ, Chrome, cỡ 1512, SPX bản thử. Đơn thử DH68607212, đã xóa, không gửi hãng.

| Việc | Kết quả |
|---|---|
| Enter chọn khách, sản phẩm, tỉnh, xã | Đạt (lỗi 2 của lượt 1 đã hết) |
| Giá SPX khi đơn chưa lưu | Đạt: 50.000đ |
| Lấy theo phí HVC | Đạt: thu khách 230.000 → 250.000đ |
| Lưu, tải lại trang | Đạt: nhớ 700 gram, giao một phần, phí từ chối nhận |
| Sửa: 2 cái, 1.200 gram, tắt giao một phần | Đạt: thu khách 450.000đ, máy chủ ghi đúng lựa chọn mới |
| Xem trước phiếu in A5 | Đạt: ghi "Chưa gửi hãng, chưa có mã vận đơn" |
| Hủy, mở lại, xóa, Lịch sử sửa xóa | Đạt |
| Hỏi giá mỗi tỉnh một xã (0,5 kg), sau khi đồng bộ địa giới | 31/34 tỉnh có giá: 30.000đ hoặc 50.000đ |

Quảng Ninh, Bắc Ninh, Đồng Nai lúc đầu bị SPX từ chối vì SPX còn dùng tên "Tỉnh …". Sửa tệp địa chỉ (PR 237) rồi đồng bộ
lại: cả 15 xã đã thử có giá, đủ 34/34 tỉnh. Sáu xã tên có dấu nháy (Ea H'Leo, Cư M'gar, Ea M'Droh, M'Drắk, Cư M'ta, B'Lao)
đồng bộ lại lúc 12:55 ngày 28/12, hỏi giá lại đều được. Còn 3 phường SPX chưa giao tới, xem `docs/carriers/spx.md`. Hai xã bị từ chối ở lần hỏi đầu, hỏi lại 3 lần đều được, chưa rõ nguyên nhân.

# Nghiệm thu lượt 3: gửi đơn sang SPX bản thử (28/12/2026, chủ shop OK)

Đơn giả DH84814407, máy chủ `test-stable.spx.vn`.

| Việc | Kết quả |
|---|---|
| Hộp xem lại trước khi gửi | Đạt: đúng khách, dịch vụ, cước 50.000đ, thu 230.000đ |
| Gửi SPX | Đạt: một lần, có mã SPXVN06859065136C, đơn sang Chờ thu gom |
| Mã chia | Đạt: 104125, mã trả hàng "Test RR pickup"; SPX bản thử không trả mã vùng nên ô đó trống |
| Xem trước phiếu A5, 80mm, nhãn | Đạt: mã vạch, mã chia (A5, nhãn), QR (A5) |
| Báo hãng hủy | Đạt: SPX đồng ý, vận đơn hủy, đơn sang HVC hủy, hàng giữ cho đơn đã nhả |
| Lịch trình | Đạt: đủ các bước |

Sửa sau lượt này, chưa lên máy chủ: dòng lỗi ở bảng giá ghi tên hãng, không hiện "0 ngày" (PR 236); vận đơn hiện "SPX thử · 1",
nay hiện tên dịch vụ. Test: `QuoteTable.test.tsx`, `quoteRules.test.ts`.

Chưa kiểm: tài khoản SPX chạy thật, shipper quét mã trên phiếu in ra giấy, hành trình giao hàng do SPX gửi về, khung 375.
Ở lại trên máy chủ: đơn DH84814407 và vận đơn của nó, đều đã hủy.
