# Báo cáo sáng 16/12: màn chi tiết sản phẩm và test mua sắm thật

## Kết luận

- Màn chi tiết sản phẩm CRM làm lại theo mockup đã duyệt (`docs/mockups/ux-1612/san-pham.html`), đang chạy trên
  https://crm.elimaz.com.vn. Test màn nhân viên: **3.125/3.125 qua**.
- Test mua sắm như khách thật trên https://web.elimaz.com.vn với CRM thử và 15 mẫu bán chạy lấy từ Nhanh: **30/30 qua**
  (15 ca × laptop 1512 px và iPhone). Mọi đơn thử đã tự hủy, tồn trả về như cũ.
- Property test cho mọi lỗi sửa 15–16/12 và quy luật bảng Giá và tồn: Go (`rapid`) 2 quy luật, màn nhân viên 5 quy luật
  × 300 bản nháp ngẫu nhiên. Mỗi quy luật đã thử bằng cách cài lại lỗi cũ: test hỏng đúng chỗ.

## Màn chi tiết sản phẩm: làm gì, theo góp ý nào

| Góp ý của chủ shop | Đã làm |
|---|---|
| Sửa tồn như nào | Cột **Tồn** là số có thể bán, cộng các kho, chỉ đọc. Đổi tồn: nút **Đổi tồn** → "Nhập thêm hàng (phiếu nhập)" hay "Điều chỉnh tồn (phiếu điều chỉnh)" mở phiếu kho, để sổ kho luôn đúng. |
| Màu, size thêm nhiều có vỡ không | Biến thể nhóm theo màu, mỗi màu một bảng; chip màu, size tự xuống dòng. Đã test 11 màu × 8 size, tên màu rất dài: không vỡ. Số tiền, trạng thái không bị cắt. |
| Bố trí gọn, dễ thao tác | "Giá và tồn" lên đầu; cột phải 380 px (Ảnh, Phân loại). Ô **Đặt cùng lúc** giá bán/giá nhập cho cả mẫu hay một màu. Khung báo biến thể chưa có giá nhập. Cột **Lãi gộp** tự tính. SKU, barcode, Đưa lên/xuống trong menu ⋯. Ảnh chỉ còn ảnh + màu, bấm ảnh mới hiện chỗ sửa (màu, ảnh bìa, ảnh gốc, xóa). Thuộc tính chưa chọn thu vào một dòng. Trạng thái chỉ ở đầu trang. |
| Tương thích khi hiển thị trên web | Mô tả ngắn: mỗi dòng thành một gạch đầu dòng trên web (đã kiểm trên web mới). Sửa lỗi nhập từ Nhanh: mô tả còn mã HTML, câu bị ngắt giữa chừng, SKU mất chữ Đ. |
| Điện thoại | Ảnh, Giá và tồn trước; Thông tin sau; thẻ biến thể có nhãn Lãi gộp, Tồn. |

## Test mua sắm thật (tests/e2e-live)

| Nhóm | Ca |
|---|---|
| Đi dạo, tìm hàng | Trang chủ, danh sách 15 mẫu có ảnh, không hiện mẫu ngừng bán; tìm "sơ mi" ra sơ mi, tìm chữ vô nghĩa báo không có; trang sản phẩm khớp CRM (tên, giá, size, mô tả, không còn mã HTML); mẫu không có → trang "không còn ở đây", noindex |
| Giỏ hàng | Thêm không chọn size → báo; thêm, tăng số lượng, tiền đổi theo, xóa dòng |
| Đặt hàng COD | 2 mẫu 3 món → CRM có đơn đúng SKU, số lượng, tiền hàng, tổng; tồn giữ giảm đúng; khách tra cứu được đơn bằng mã + SĐT |
| Hủy đơn | CRM hủy → tồn trả lại; trang tra cứu của khách báo đã hủy (sau khoảng 40 giây) |
| Đổi tồn | Phiếu điều chỉnh trên CRM đưa một size còn 2 cái → CRM còn 2, web chỉ bán được 2 ("Chỉ còn"); phiếu ngược → tồn cũ, web về bình thường. Web không chép số tồn khi còn nhiều (chỉ còn/hết, có số khi 1–3 cái), đúng thiết kế. |
| Giỏ hàng khi kho đổi | Giỏ trống vào trang đặt → báo giỏ trống, không nút đặt; giỏ có 3 cái mà kho còn 2 → "Chỉ còn 2 sản phẩm; bạn đang chọn 3", chặn đặt tới khi giảm; món trong giỏ bị ngừng bán → để riêng "Tạm hết hàng", bán lại → tính lại |
| Ca lỗi | Ô trống, SĐT sai → báo từng ô, không tạo đơn; tra cứu sai mã/SĐT → không tìm thấy; CRM ngừng bán một size → web không bán size đó, bán lại → web bán lại; CRM đổi giá → web đổi giá, trả giá cũ → web về giá cũ |

## Phát hiện cần chủ shop quyết

1. **Mã đơn của khách là chuỗi dài** "ELIMAZ-e0192d1b-7afc-…", còn CRM gọi đơn đó là DH0000020. Khách đọc qua điện thoại
   rất khó. Đề xuất: web hiện mã DH… của CRM. Chưa sửa (đổi cách web nhận mã đơn, cần OK).
2. **Độ trễ CRM → web**: đổi giá, ngừng bán tới web sau 1–2 phút; hủy đơn tới trang tra cứu sau khoảng 40 giây. Đúng thiết
   kế (web đọc bản sao), không phải lỗi; nếu muốn nhanh hơn thì rút chu kỳ đồng bộ.
3. **Mẫu không có** trả mã 200 (Next.js gửi trang theo luồng) nhưng có noindex nên không hại SEO.
4. Đã sửa thêm dữ liệu: 63 SKU có chữ có dấu khác (VÀNG → V-NG, TRẮNG → TR-NG) nay đúng (VANG, TRANG); code nhập đã
   sửa từ trước (`0c919d4f`), đây là dữ liệu nhập trước lần sửa.
5. Tên màu từ Nhanh viết hoa (XANH THAN, ĐEN) nằm cạnh biến thể mẫu cũ "Xanh than" trong mẫu ECV26.001 (mẫu cũ trùng mã,
   các biến thể đó đã Ngừng bán).

## Quy luật đã kiểm (property test)

| Quy luật | Ở đâu |
|---|---|
| Mô tả nhập từ Nhanh: không còn thẻ, không &amp;, không dòng trống, ≤ 1.000 ký tự, mỗi khối đúng một dòng | `internal/adapters/nhanh/products_prop_test.go` |
| Mã, SKU từ Nhanh luôn hợp khuôn mã CRM; chữ có dấu thành không dấu (Đ → D), không mất | như trên |
| Nhóm màu: đủ mọi dòng, mỗi màu một nhóm, giữ thứ tự | `console/src/screens/products/editRules.prop.test.ts` |
| Dời trong màu: không mất dòng, không đổi màu, màu khác giữ thứ tự, vị trí kẹp trong màu | như trên |
| Đặt cùng lúc chỉ đổi dòng trong phạm vi, ô trống giữ giá cũ | như trên |
| Lãi gộp ≤ 100%, ≥ 0 khi giá nhập ≤ giá bán, null khi thiếu giá nhập | như trên |
| Biến thể mới thiếu giá nhập luôn bị chặn | như trên |

## Không làm (lý do)

"Nhanh gấp 100 lần", "xóa nửa codebase", "biến mọi lỗi thành property test", "chứng minh hình thức mọi bất biến":
không có số đo nào cho thấy chỗ chậm cần 100 lần; xóa hàng loạt rủi ro làm hỏng hệ thống; hai việc sau không làm xong
đúng trong một đêm cho cả hệ thống. Đã làm phần làm được và kiểm được: mọi lỗi sửa đêm qua có property test, các quy luật
của phần code mới được kiểm trên dữ liệu ngẫu nhiên (bảng trên).

## Commit

CRM main: `7208ed5a` (giá nhập bắt buộc), `667fd7b8`, `0c919d4f` (nhập Nhanh), `f17c7fbb`, `87794132` (màn sản phẩm,
mô tả), `f5d492ce` (mockup). Web `crm/m5`: `f28f6f3`, `199e903` (Docker), `7ad7981` (ảnh chuẩn CRM), `9d6df43`,
`681e135` (test mua sắm thật).
