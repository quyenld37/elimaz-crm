# CTV: tự kiểm trọn luồng (việc 8)

Chạy trên trình duyệt với dữ liệu giả, ở ba cỡ 1512, 768, 375. Tên ảnh có đuôi là cỡ màn. Người, số điện thoại, số
tài khoản, tiền đều là số bịa. Đồng hồ của bản giả được chỉnh từ 03/10 tới 02/12/2026 để đi qua hai kỳ chi.

**Dựng sẵn** nghĩa là bước CRM không làm được trong bản giả, nên tạo thẳng bằng dữ liệu, không phải đã chạy thật.

## Luồng 1. Từ đăng ký tới đã trả: đạt

| Bước | Ảnh | Làm bằng |
|---|---|---|
| Đăng ký trên web, đã chấp nhận điều khoản | `8-1a` | Dựng sẵn |
| Xác thực danh tính. Đủ 30 người thì nút Duyệt khóa, phải tạm dừng một người | `8-1b` | Bấm trên màn |
| Duyệt, có mã THU900 | `8-1c`, `8-1d` | Bấm trên màn |
| Nhập và duyệt thông tin nhận tiền | `8-1e` | Bấm trên màn |
| Đơn web 2 món, hoa hồng Dự kiến | `8-1f` | Dựng sẵn |
| Đã giao, sang Chờ duyệt | `8-1g` | Dựng sẵn |
| Hết 14 ngày, sang Được duyệt | `8-1h` | Dựng sẵn |
| Lập kỳ thử 10/2026, đối soát xong; số dư không đổi | `8-1i`, `8-1j` | Bấm trên màn |
| Lập kỳ thật; người lập không tự duyệt được | `8-1k` | Bấm trên màn |
| Người thứ hai (Thu Hà) duyệt, xuất bảng, ghi đã trả | `8-1l`, `8-1m`, `8-1n` | Bấm trên màn |
| Số dư về 0, kỳ tự đóng | `8-1o`, `8-1p` | Xem trên màn |

## Luồng 2. Khách hoàn 1 món sau khi đã trả: đạt

| Bước | Ảnh | Làm bằng |
|---|---|---|
| Khách trả 1 trong 2 chiếc, số dư âm 124.934đ | `8-2a` | Phiếu trả dựng sẵn |
| "Vì sao ra số này" nói rõ tên quy tắc và phần bị thu lại | `8-2b` | Bấm trên màn |
| Đơn mới của CTV, đã giao, hết 14 ngày | | Dựng sẵn |
| Kỳ 11/2026 đã trừ phần hoàn, có khấu trừ thuế; trả xong số dư về 0 | `8-2c`, `8-2d` | Bấm trên màn |

## Luồng 3. Tự mua và trùng địa chỉ: đạt

| Bước | Ảnh | Làm bằng |
|---|---|---|
| CTV tự mua: không có dòng hoa hồng nào | `8-3a` | Đơn dựng sẵn |
| Trùng địa chỉ: đơn vào Cần xem | `8-3b` | Đơn dựng sẵn |
| Bấm Không tính, ghi lý do; 87.900đ bị lấy lại | `8-3c`, `8-3d` | Bấm trên màn |

Máy chủ mới là nơi phát hiện tự mua và trùng địa chỉ. Bản giả chỉ dựng sẵn kết quả, không kiểm phần phát hiện.

## Luồng 4. Dưới 200.000đ thì dồn: đạt

| Bước | Ảnh | Làm bằng |
|---|---|---|
| CTV thứ hai (MAU900) và hai đơn | | Dựng sẵn |
| Kỳ 10/2026: 145.000đ, dồn sang kỳ sau | `8-4a` | Bấm trên màn |
| Kỳ 11/2026: 145.000 + 90.000 = 235.000đ, đủ ngưỡng, đã trả | `8-4b`, `8-4c` | Bấm trên màn |

## Bảng cộng tay

Tính riêng từ tiền đơn và tỷ lệ, không dùng mã của màn hay của bản giả, rồi so với chữ đọc trên màn. Khớp từng đồng ở
cả ba cỡ.

**THU900**

| Việc | Cách tính | Số tiền |
|---|---|---|
| Sơ mi, quy tắc 8% | 1.259.335 × 8% = 100.746,8 | 100.747đ |
| Chân váy 2 chiếc, 10% | 2.498.670 × 10% | 249.867đ |
| Đơn trùng địa chỉ, 10% | 879.000 × 10%, rồi Không tính | +87.900đ, −87.900đ |
| **Kỳ 10/2026** | 100.747 + 249.867 | **350.614đ**, đã trả |
| Khách hoàn 1 trong 2 chiếc | 249.867 ÷ 2 = 124.933,5 | −124.934đ |
| Đơn mới, 10% | 62.345.680 × 10% | 6.234.568đ |
| **Kỳ 11/2026, trước thuế** | 6.234.568 − 124.934 | **6.109.634đ** |
| Thuế 10% (từ 5.000.000đ) | 610.963,4, bỏ phần lẻ | 610.963đ |
| Thực nhận | 6.109.634 − 610.963 | 5.498.671đ |

Đối chiếu cuối: đã trả 350.614 + 5.498.671 = 5.849.285đ; thuế 610.963đ; số dư còn 0đ. Tổng các dòng sổ = số dư = khoản
trong kỳ chi.

**MAU900:** 1.450.000 × 10% = 145.000đ; 900.000 × 10% = 90.000đ; kỳ 11/2026 trả 235.000đ.
**Cả kỳ 11/2026:** 5.498.671 + 235.000 = 5.733.671đ, đúng dòng Tổng cộng trên màn.

## Thiếu quyền: đạt

Bỏ lần lượt chín quyền đầu, mỗi lần mở 16 trang CTV ở 1512. Bỏ `affiliate.read` thì mở Tổng quan và Danh sách CTV ở ba
cỡ. Không lần nào màn gọi API cần quyền đang thiếu, không có lỗi 403.

| Thiếu quyền | Mất trên màn |
|---|---|
| `affiliate.manage` | Thêm CTV, xác thực, duyệt, sửa, tạm dừng, đóng, đổi mã, nhập thông tin nhận tiền |
| `affiliate.adjust` | Điều chỉnh số dư |
| `affiliate.attribution.manage` | Không tính, Gắn vào đơn |
| `affiliate.attribution.release` | Cho tính, duyệt đề nghị gắn đơn (Màn 10) |
| `affiliate.payout.prepare` | Lập kỳ, Làm mới, Hủy kỳ |
| `affiliate.payout.approve` | Duyệt kỳ, Duyệt thông tin nhận tiền |
| `affiliate.payout_profile.read` | Xem đầy đủ |
| `affiliate.rules.manage` | Tạo quy tắc, Tạo phiên bản mới |
| `affiliate.rules.approve` | Duyệt, Bỏ nháp, Ngừng quy tắc |
| `affiliate.settings.manage` | Sửa cài đặt (ô bị khóa), xác nhận thuế, soạn và phát hành điều khoản, đối soát, xóa hồ sơ |
| `affiliate.read` | Cả menu CTV |

Ảnh: `8-5-chi-xem-*` là người chỉ có quyền xem; `8-5-khong-co-quyen-xem-ctv` và `8-5-mo-thang-duong-ctv` là người không
có quyền xem. Các bảng của người chỉ xem: hồ sơ, Cần xem, kỳ chi, quy tắc.

## Thao tác tiền khi bấm nhanh, rớt mạng, hai người cùng làm: đạt

| Thao tác | Bấm hai lần | Mất câu trả lời | Người khác làm trước |
|---|---|---|---|
| Điều chỉnh số dư | Ghi một lần | Ghi một lần, kể cả rớt hẳn rồi bấm lại (`8-6a`) | Không thử |
| Duyệt kỳ | Duyệt một lần | Duyệt một lần | Không duyệt, báo người khác vừa sửa (`8-6b`) |
| Ghi đã trả | Ghi một lần | Ghi một lần, nút khóa vì đã ghi (`8-6c`) | Không ghi lần hai, giữ mã của người trước (`8-6d`) |
| Chuyển lỗi | Ghi một lần | Ghi một lần, số dư giữ nguyên | Không thử |
| Không tính | Lấy lại một lần | Lấy lại một lần | Giữ quyết định trước, báo ai đã xử lý (`8-6e`) |
| Lập kỳ | Đúng một kỳ | Đúng một kỳ | Không thử |

Sau tất cả, tổng sổ vẫn bằng số dư ở cả 60 CTV.

## Lỗi đã tìm và sửa

- Quy tắc Riêng CTV chọn "Một sản phẩm" mà bỏ trống vẫn lưu, và áp cho mọi sản phẩm. Nay không lưu được. Có test.
- Cần xem ở máy tính bảng: tên CTV và lý do bị bóp, mỗi dòng một chữ cái. Nay xếp dọc khi khối hẹp.
- Lịch sử số dư và bảng kỳ chi ở máy tính bảng: cột Loại, cột CTV quá hẹp. Đã nới.
- Bản giả tính 10% cho mọi đơn dù quy tắc áo sơ mi là 8%, KOC là 15%. Đã sửa, ảnh `4-*`, `5-*` đã chụp lại.

## Lý do duyệt và ba tổng của kỳ chi (CTV-6)

Chụp ở 1512, 768, 375, vẫn với dữ liệu giả.

| Xem gì | Ảnh |
|---|---|
| Đã duyệt: có Người duyệt và Lý do duyệt, lý do 500 ký tự có xuống dòng và chuỗi dính liền | `9-nhan-tien-ly-do-dai`, cuối trang ở 375: `9-nhan-tien-ly-do-dai-cuoi` |
| Duyệt từ trước, không có lý do: không hiện dòng Lý do | `9-nhan-tien-khong-ly-do` |
| Lý do có dãy từ 9 chữ số ("26-12-2026 9 giờ"): báo ngay dưới ô | `9-hop-duyet-day-so` |
| Kỳ chi có một khoản chịu thuế | `9-ky-chi-khoan-chiu-thue` |
| Dòng Tổng cộng đủ Tổng, Thuế, Thực nhận | `9-ky-chi-ba-tong` |

Ghép `main` mới làm `?thu=bo-<quyền>` và `la-thu-ha` của bản giả mất tác dụng. Đã sửa, có test trong `devGia.test.ts`.

## Chống gian lận và người thứ hai duyệt (Màn 10)

Chụp ở 1512, 768, 375 (`10-mua-them` không có 768), dữ liệu giả. Trong bản giả, "Mẫu" là QUYNH002, "Thử" là SEN001;
Quyên là Chủ shop, `?thu=la-thu-ha` là Thu Hà, nhân viên.

| Ca trong bảng ví dụ | Đơn giả | Kết quả |
|---|---|---|
| Mẹ của CTV mua 600.000đ | DH33000001 | 60.000đ |
| Khách quen mua 4 lần, 2.000.000đ | DH33000010 đến 13 | 200.000đ |
| Một đơn 5.000.000đ | DH33000020 | Giữ. Cho tính thì 500.000đ |
| 50 đơn 879.000đ cùng nhà | DH33000100 đến 149 | 3 đơn tính, 263.700đ; 47 đơn giữ |
| CTV mua qua mã CTV khác | DH33000030 | Không tính, 0đ |
| Nhân viên gắn đơn cho CTV | DH33000060 | Chờ duyệt thì 0đ. Duyệt xong 87.900đ |
| Đơn đổi của đơn đang giữ | DH33000040, 41 | Xử lý ở đơn gốc, đơn đổi theo |

| Xem gì | Ảnh |
|---|---|
| Cần xem: đề nghị chờ duyệt, đơn máy giữ, tên dài | `10-can-xem` |
| Các đơn cùng người nhận, tổng đã mua, mốc giữ | `10-nguoi-mua`, lỗi tải: `10-loi` |
| Hộp Cho tính, hộp Duyệt đề nghị | `10-cho-tinh`, `10-duyet` |
| CTV tạm dừng nên chưa duyệt được | `10-duyet-loi` |
| Người mua mua thêm trong lúc duyệt: báo số trước, số nay | `10-mua-them` |
| Đề nghị của chính mình: chỉ hủy được | `10-cua-minh` |
| Không có gì cần xem | `10-trong` |
| Hồ sơ: đề nghị đang chờ; Gắn vào đơn; cộng số dư Gửi duyệt | `10-ho-so`, `10-gan-don`, `10-cong-so-du` |
| Trùng CCCD thì chặn, trùng tài khoản thì cảnh báo | `10-trung-cccd`, `10-trung-tai-khoan` |
| Kỳ chi: số đơn, người nhận, đơn gắn tay, đơn từng giữ | `10-ky-chi` |
| Cài đặt: hai ô mốc giữ; gợi ý điều khoản có thêm ba ý | `10-cai-dat`, `10-dieu-khoan` |
| Phiếu trả của đơn đã trả hoa hồng | `10-phieu-tra` |
| Sổ ghi "Hoàn hàng" | `10-so-du` |

Màn đã gọi API sinh của CTV-7, 8, 9 (`console/src/api`), không còn kiểu tạm. Ảnh `10-*` chụp với dữ liệu giả.

## Nghiệm thu với máy chủ thật (28/12/2026)

Máy chủ, database, màn hình thật dựng tạm trên GitHub Actions, dữ liệu giả: **100/100 bước đạt**,
https://github.com/quyenld37/elimaz-crm/actions/runs/52169286572 (nhánh tạm `ci/nghiem-thu-ctv-2812`, không gộp). Ảnh `9-that-*`. Không
dùng SQL; thời gian đi tới bằng cách vặn đồng hồ máy CI. Đặt đơn, giao hàng, đổi hàng gọi API.

- Đủ các ca của bảng ví dụ việc 11; người thứ hai duyệt; quyền từng vai; trùng CCCD, trùng tài khoản.
- Ba kỳ chi liên tiếp: thuế, dồn kỳ, số dư âm cấn trừ, chuyển lỗi rồi chi lại, hủy rồi lập lại, tạm dừng giữa chừng; đối soát
  sổ khớp.
- Lỗi tìm ra và đã sửa (CTV-10): lập kỳ xong mới tạm dừng CTV thì vẫn duyệt chi được; tiền trong Excel là chữ.
- **Lượt bổ sung trên `main` tới PR #244:** 132/132 bước đạt,
  https://github.com/quyenld37/elimaz-crm/actions/runs/52213921129. Thêm 12 bước bấm thật ở 375, 14 bước ghi ở màn Khách,
  6 bước WebKit của Playwright cỡ iPhone 15 (không phải iPhone thật). Một lượt trước đó (52208293646) bị treo, GitHub cắt,
  không còn nhật ký nên chưa rõ nguyên nhân.
- **Chờ chủ shop chốt:** đơn đặt lúc CTV tạm dừng, xác nhận sau khi mở lại, hiện vẫn được tính.

## Khác plan, cần chủ shop biết

- Bấm Không tính, sổ từng ghi nhầm là "Hoàn hàng" (`8-3d`). Màn 10 đã tách: "Hoàn hàng" và "Không tính" theo lý do máy
  chủ trả; không rõ lý do thì ghi "Trừ hoa hồng".
- Nhóm "Chờ người thứ hai duyệt" nằm trên "Đơn máy giữ", vì đơn giữ có thể dài hàng chục dòng.
- "Dự kiến" của CTV gồm cả hoa hồng của đơn đang giữ, theo cách máy chủ cộng: SEN001 hiện 4.395.000đ dù mới 263.700đ được
  tính.
- Khi Ghi đã trả mà rớt mạng, thông báo nổi nói "Bấm lại để gửi lại", còn trong hộp nói khoản đã được ghi và khóa nút.
  Tiền không sai; câu trong hộp là câu đúng.

## Chưa kiểm gì

- Website: trang đăng ký CTV, ô nhập mã, link giới thiệu.
- iPhone, điện thoại Android thật: mới chạy Chrome và WebKit thu về cỡ điện thoại.
- Thiếu từng quyền ở 768 và 375: chỉ xem ca chỉ có quyền xem và ca không có quyền xem.
