# Plan module Sản phẩm

**02/01/2027:** chủ shop bỏ một số dòng khóa trên menu; danh sách ở `tong.md`, mục "Bỏ khỏi menu". Chỗ nào dưới đây còn ghi khóa thì theo đó.

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/san-pham.md`. Giao diện: `DESIGN.md`. Quy ước chung cho mọi module (khóa, bảng, popup, lỗi): `docs/plan/tong.md`.

**Mục tiêu:** tìm một sản phẩm, thấy ngay giá và còn bao nhiêu cái ở từng màu, từng size; thêm và sửa sản phẩm trong một popup.

**Phạm vi luồng chính** (chủ shop chốt 20/12): danh sách, thêm, sửa, xem tồn theo từng màu và size. Phần còn lại của Nhanh vẫn hiện, có ổ khóa.

**Chủ shop 23/12 (tối) xác nhận vẫn khóa:** In mã vạch (việc 12); Xuất dữ liệu ra Excel (việc 11); tab Website của sản phẩm (việc 13); Đổi trạng thái nhiều sản phẩm (7b; trên Nhanh sản phẩm gần như để Mới hết). **Dữ liệu Nhanh chỉ kéo về để thử, không chuyển toàn bộ sang CRM.**

**Cách làm:** dựng màn mới ở `console/src/screens/products/`, dùng lại bảng, popup, bộ lọc của màn Đơn hàng và luật đã có (`productRules.ts`, `editRules.ts`, `imageRules.ts`).

## Tiến độ

Phần A, dữ liệu giả:

- [x] 1. Danh sách, bộ lọc, phân trang
- [x] 2. Thêm sản phẩm, sửa sản phẩm
- [x] 3. Chi tiết sản phẩm: Thông tin, Tồn kho, Ảnh
- [x] 8. Danh mục (chủ shop 23/12 tối: làm, luồng nghiệp vụ như Nhanh)
- [x] 9. Thuộc tính: xem, thêm thuộc tính, thêm giá trị như màu, size mới (chủ shop 23/12 tối: mở khóa); sửa, xóa thuộc tính và giá trị (chủ shop 24/12)
- [x] 7. Xóa sản phẩm, Đã xóa (chủ shop 23/12 tối: mở khóa)
- [x] 4. Menu Sản phẩm, các mục phụ khóa
- [x] 5. Tự kiểm trọn luồng → chủ shop chốt giao diện

Phần B:

- [x] 6. Nối API thật

**Để sau, đang khóa:**

- [ ] 7b. Đổi trạng thái nhiều sản phẩm
- [ ] 10. Nhà cung cấp
- [ ] 11. Nhập từ Excel, Xuất dữ liệu
- [ ] 12. In mã vạch
- [ ] 13. Tab Website của sản phẩm: chủ shop duyệt 28/12, chưa làm
- [ ] 14. Các màn máy chủ chưa có gì

## Từng mục của Nhanh: làm hay khóa

| Mục của Nhanh | CRM | Ghi chú |
|---|---|---|
| Danh sách, bộ lọc, cột tồn | Làm | Việc 1 |
| Thêm mới, Sửa: thông tin cơ bản, giá, ảnh, sản phẩm con | Làm | Việc 2 |
| Chi tiết: Thông tin, Tồn kho, Ảnh | Làm | Việc 3 |
| Chi tiết: XNK | Làm | Chủ shop 23/12 đêm: mở khóa; cùng dữ liệu với `kho-hang.md`, việc 9 |
| Chi tiết: Website | Làm | Việc 13, mở khóa 28/12 |
| Chi tiết: Khuyến mại, Lịch sử sửa | Làm | Việc 15, mở khóa 02/01/2027 |
| Chi tiết: Kênh bán, API | Bỏ | Chủ shop 02/01/2027, `tong.md` mục "Bỏ khỏi menu" |
| Menu dòng: Sửa | Làm | |
| Menu dòng: Xóa | Làm | Việc 7. Log của Nhanh có 39 lần xóa sản phẩm |
| Menu dòng: Khuyến mại, Xem trên website | Khóa | |
| Nhập file, Xuất, Excel combo, In mã vạch, Đổi trạng thái, Set SP hot, new, cha con, Gắn nhãn, Gỡ nhãn, Xóa nhiều, Giá theo chi nhánh, Cập nhật danh mục | Khóa | |
| Danh mục | Làm | Việc 8 (chủ shop 23/12 tối) |
| Thuộc tính | Làm | Việc 9. Trên Nhanh, Màu sắc có 87 giá trị lúc chiều 23/12 và 88 lúc tối: shop thêm màu mới thường xuyên |
| Nhà cung cấp | Khóa | Việc 10. Trên Nhanh shop có 0 nhà cung cấp |
| Thương hiệu | Làm | Việc 15, mở khóa 02/01/2027 |
| Lô, Thời gian lưu kho, Tồn kho, In mã vạch, Lịch sử sửa xóa | Khóa | Việc 12, 14 |

Không mục nào bị bỏ.

---

## Việc 1. Danh sách, bộ lọc, phân trang

**Mở từ đâu:** menu trái "Sản phẩm".

**Hiện gì,** từ trên xuống:
- Tiêu đề, nút **Thêm mới ▾** góc phải: Thêm sản phẩm; Nhập từ file (khóa); Nhập từ Excel sản phẩm Combo (khóa).
- Tab: Sản phẩm; Lịch sử sửa xóa (khóa).
- Một hàng bộ lọc: Cửa hàng, ID, Tên/mã sản phẩm, Danh mục, Tồn (Còn tồn, Còn có thể bán), nút Lọc thêm, nút Thao tác ▾ và nút Cột. Nút Lọc thêm mở khung "Tất cả bộ lọc" như Nhanh (mở xem 24/12): Cửa hàng, ID, Tên/mã sản phẩm, Danh mục, Tồn, Danh mục nội bộ, ID từ API, ô tích "Tồn theo SP cha", IMEI, ID cha, Tồn từ – đến, Ngày tạo, Cha con, Trạng thái tồn, Thương hiệu, Loại, Nhà cung cấp, Nhãn, Giá, Đặc điểm, Tag website, Giá từ – đến, Trạng thái bán, Cân nặng; tab thứ hai "Bộ lọc hay dùng" của shop đang trống. CRM: năm ô đầu đã nằm trên hàng lọc; trong khung làm thêm **Trạng thái bán**; các ô còn lại hiện có ổ khóa (Nhãn khóa vì gắn nhãn sản phẩm đang khóa, xem mục Rà 24/12 ở cuối tệp; Nhà cung cấp khóa vì shop có 0 nhà cung cấp).
- **Mặc định không hiện sản phẩm Ngừng bán, như Nhanh** (thử 24/12 đêm bằng sản phẩm test). Muốn xem thì chọn ô Trạng thái bán: Tất cả trạng thái, Chưa có trạng thái, Mới, Đang bán, Ngừng bán, Hết hàng. Khi đang lọc khác mặc định, hàng lọc hiện rõ ô này để người dùng biết vì sao thiếu hay thừa dòng.
- Bảng, cột theo thứ tự của Nhanh: ô tích, Ảnh, Mã vạch, Mã, Tên, Giá vốn, Giá bán, Tồn, Đang giao hàng, Tồn trong kho, Tạm giữ, Có thể bán, Bán, menu. **Cột "Bán" là biểu tượng trạng thái bán của sản phẩm** (Mới, Đang bán, Ngừng bán, Hết hàng), không phải số đã bán (xem Nhanh 24/12). Trên Nhanh bấm vào biểu tượng thì mở popup "Sửa trạng thái sản phẩm" (một ô Trạng thái bán, nút Cập nhật): CRM hiện biểu tượng, bấm để sửa nhanh thì khóa; đổi trạng thái làm trong form Sửa (việc 2).
- **Mỗi sản phẩm một nhóm dòng:** dòng cha chữ đậm (ảnh, mã, tên, số cộng của các con); bên dưới mỗi màu và size một dòng. Nút mũi tên ở dòng cha để thu gọn, mở ra; mặc định mở như Nhanh.
- Cột số căn phải. Có thể bán là số nổi nhất: 0 thì đỏ "Hết hàng", âm thì đỏ kèm số thiếu.
- Chân bảng và phân trang như màn Đơn hàng. Bảng vừa màn hình, chỉ các dòng cuộn.
- Điện thoại: mỗi sản phẩm một thẻ (ảnh, tên, mã, khoảng giá), bấm mở ra các màu và size với giá, có thể bán.

**Bấm từng bước:**
1. Gõ tên hoặc mã (không dấu vẫn ra) → bảng lọc ngay.
2. Bấm dòng → mở chi tiết (việc 3). Đóng lại vẫn đúng chỗ đang xem.
3. Bấm tiêu đề cột Mã, Tên, Giá vốn, Giá bán, Tồn → sắp xếp.
4. Menu dòng → Sửa → popup sửa (việc 2).

Màn này chỉ để xem, không đổi giá hay tồn.

Bật thêm được trong nút Cột: ID, Lỗi.

**Khóa gì:** các mục khóa ở bảng trên; Lưu bộ lọc, Bộ lọc đã lưu; các cột máy chủ chưa có trong nút Cột: Đơn vị tính, Giá nhập, Giá nhập + VAT, Giá bán + VAT, Giá sỉ, Giá sỉ + VAT, Tổng tồn, Bảo hành, Địa chỉ bảo hành, Tạm giữ linh kiện, Chờ nhập, Đặt trước, Đang chuyển kho.

**Khi lỗi:** đang tải hiện khung xám, không hiện "0 sản phẩm". Không có kết quả: một câu và nút Xóa lọc. Không có quyền xem kho: ẩn các cột tồn, vẫn xem được sản phẩm và giá.

**API và cách kiểm:** `listProducts`, `countProducts`, `listBalances`, `listCategories`, `listWarehouses`. Thiếu: xem việc 6. Kiểm: sản phẩm 1 màu 1 size, 30 màu × 5 size, tên dài, không ảnh, tồn 0, tồn âm, chưa có giá vốn, hơn 1 trang, 0 kết quả.

## Việc 2. Thêm sản phẩm, sửa sản phẩm

**Mở từ đâu:** nút Thêm mới; menu dòng → Sửa; nút Sửa trong chi tiết. Popup lớn trên danh sách, điện thoại là ngăn kéo từ dưới lên.

**Hiện gì:** tab **Thông tin cơ bản**; tab Website, Bảo hành, Giá chi nhánh (khóa). Trong Thông tin cơ bản, các khối theo thứ tự của Nhanh:
- **Thông tin** (trái): Tên*, Loại sản phẩm (chỉ "Sản phẩm", các loại khác khóa), Mã sản phẩm*, Trạng thái (Mới chọn sẵn, Đang bán, Ngừng bán, Hết hàng, đúng bốn tên của Nhanh), Danh mục, Nhãn, Chiều dài, rộng, cao (cm), Khối lượng (gram). Có chỗ nhưng khóa: Đơn vị tính, Mã vạch chung, Sản phẩm cha (CRM tạo màu, size ngay trong sản phẩm nên không cần chọn cha), Danh mục nội bộ, Thương hiệu, Lấy số lượng đến số thập phân; nút thêm nhanh nhãn. Nút thêm nhanh danh mục: làm (việc 8).
- **Giá** (phải): Giá nhập, Giá bán lẻ; Giá bán sỉ, VAT, Giá đã gồm VAT, Danh mục ngành nghề, Thuế, Giảm VAT (khóa). Có hai ô "Đặt giá cho mọi dòng" để khỏi gõ từng size.
- **Ảnh** (phải): tải ảnh lên, kéo đổi thứ tự, gắn ảnh vào màu. Tối đa 50 ảnh.
- **Thuộc tính:** chọn giá trị từ danh sách có sẵn của shop (Chất liệu vải, Form dáng…). Cạnh từng thuộc tính có nút + để **thêm giá trị mới** (màu, size) ngay trong form, như Nhanh: làm. **Chủ shop 23/12 (tối): thao tác phải linh hoạt, đơn giản, nhanh, hợp lý.** Cách làm: ô chọn nhiều giá trị; gõ là lọc ngay trong danh sách (shop có 88 màu); gõ tên chưa có thì dòng đầu là "Thêm màu '…'", bấm hoặc Enter là thêm và chọn luôn, không mở hộp khác, không rời form; giá trị vừa thêm dùng được ngay cho sản phẩm sau; gõ trùng tên đã có (kể cả khác hoa thường, dấu) thì chọn cái đã có, không tạo trùng. Tạo thuộc tính mới: làm ở màn Thuộc tính (việc 9).
- **Sản phẩm con:** chọn các màu, chọn các size → bảng tự sinh mỗi màu × size một dòng: Màu, Size, Mã, Mã vạch, Giá nhập, Giá bán, Trạng thái. Mã gợi ý sẵn "MÃ-MÀU-SIZE", sửa được. Mã vạch để trống thì máy tự sinh.
- **Tồn đầu:** **làm** (chủ shop 23/12: giống Nhanh, chức năng chính). Trên Nhanh đây là một tab có ô Tồn đầu, Cửa hàng, Nhà cung cấp; lưu sản phẩm thì máy tự lập phiếu "Nhập nhà cung cấp", ghi chú "Nhập tồn đầu khi thêm sản phẩm mới có thuộc tính". 90 ngày qua shop có 98 phiếu sinh theo cách này. CRM: lưu sản phẩm xong thì lập và ghi một phiếu Nhập kho cho các màu, size có số (`createStockDocument`, `replaceStockDocumentLines`, `postStockDocument`); sản phẩm lưu được mà phiếu lỗi thì báo rõ và cho nhập lại tồn, không tạo sản phẩm lần hai. Lưới tồn đầu theo từng màu, size của Nhanh chưa xem (phải chọn danh mục mới hiện): xem trước khi dựng.
- Chân popup đứng yên: Hủy, Lưu. Lưu xong hỏi đi tiếp như Nhanh: Thêm mới, Danh sách sản phẩm; In mã vạch (khóa).

**Bấm từng bước, thêm mới:**
1. Nhập tên, mã, danh mục.
2. Chọn màu, chọn size → bảng sản phẩm con hiện ra.
3. Đặt giá nhập, giá bán cho mọi dòng, sửa riêng dòng nào khác giá.
4. Tải ảnh, gắn ảnh vào màu.
5. Lưu → toast "Đã thêm sản phẩm", danh sách có dòng mới; tồn bằng số đã gõ ở Tồn đầu, không gõ thì bằng 0.

**Sửa thì khác gì:**
- **Mã sản phẩm cha không đổi được** sau khi lưu; mã, mã vạch của từng dòng con thì đổi được.
- Đổi giá bán chỉ áp cho đơn tạo sau, đơn cũ giữ giá cũ. Form không có ô Giá vốn (máy chủ tự tính, việc 6), nên không có dòng nhắc nào về đổi giá vốn.
- Màu, size đã lưu không xóa được, chỉ chuyển Ngừng bán.

**Khóa gì:** đã ghi ở từng khối. Mô tả, bài viết nằm ở tab Website (việc 13).

**Khi lỗi:** thiếu tên, mã, giá → đỏ dưới ô, nói cách sửa. Trùng mã hoặc mã vạch → chỉ đúng dòng trùng. Người khác vừa sửa → báo và cho tải lại, không đè. Ảnh hỏng, quá nặng → báo ở đúng ảnh đó, không mất các ô đã nhập. Đóng khi chưa lưu → hỏi "Bỏ thay đổi?".

**API và cách kiểm:** `createProduct`, `updateProduct`, `addVariant`, `updateVariant`, `reorderProductVariants`, `setProductClassification`, `createUpload`, `completeUpload`, `attachProductImage`, `reorderProductImages`, `setProductImageColor`, `deleteProductImage`, `listAttributes`, `listTags`: đủ.
Kiểm: 1 màu 1 size, 10 màu × 5 size, chỉ có size (xem mục Rà 24/12 ở cuối tệp), giá khác nhau theo size, trùng mã, mất mạng giữa lúc lưu, hai người cùng sửa.

## Việc 3. Chi tiết sản phẩm

**Mở từ đâu:** bấm một dòng ở danh sách. Popup trên danh sách.

**Hiện gì:** đầu popup có ảnh, tên, mã, trạng thái, nút Sửa, nút Thao tác ▾. Tab theo thứ tự của Nhanh:
- **Thông tin:** Trạng thái, Tên, Mã, Danh mục, Khối lượng, Kích thước; Giá nhập, Giá vốn, Giá bán (kèm % lãi); bên phải là Nhãn. Dưới là bảng sản phẩm con: Mã vạch, Mã, Tên, Giá bán, Tồn, Đang giao hàng, Tồn trong kho, Tạm giữ, Có thể bán; nút Thêm sản phẩm con (mở popup sửa,
  đúng khối Sản phẩm con).
- **Tồn kho:** mỗi kho một dòng: Kho, Tồn, Lỗi, Đang giao hàng, Tồn trong kho, Tạm giữ, Có thể bán. Chọn được một màu, size hoặc cả sản phẩm.
- **Ảnh:** ảnh theo từng màu, bấm xem lớn.
- **XNK:** các lần nhập, xuất của sản phẩm này, cột như tab Sản phẩm xuất nhập kho (`kho-hang.md`, việc 9). Từ danh sách sản phẩm cũng mở thẳng được lịch sử nhập xuất của một dòng, như Nhanh; bấm vào đâu (Mã sản phẩm hay biểu tượng trên dòng): hai bản ghi về Nhanh đang lệch nhau, xem mục Rà 24/12 ở cuối tệp.
- Khuyến mại, Website, Lịch sử sửa, API: khóa.

**Bấm từng bước:** mở → xem tab Thông tin → bấm Tồn kho để xem từng kho → đóng. Chỉ xem, không đổi gì.

**Khóa gì:** các tab trên; Mã vạch chung, Thương hiệu, Loại, Nhà cung cấp, Đơn vị tính, Người tạo, Ngày tạo, Giá sỉ, bảng Kênh bán; trong Thao tác: In mã vạch, Sửa trên website, Chia thuộc tính; các cột Đang xuất chuyển kho, Chờ nhập, Tạm giữ linh kiện, Bảo hành, Đặt trước; link Tìm đơn hàng đang chuyển, tạm giữ.
Các mục "Tính lại số…" của Nhanh cũng khóa: CRM tính tồn từ sổ kho nên không cần, nhưng chưa bỏ khi bạn chưa đồng ý.

**Khi lỗi:** sản phẩm vừa bị người khác xóa → một câu, đóng popup, tải lại danh sách.

**API và cách kiểm:** `getProduct`, `getProductClassification`, `listBalances`: đủ cho tab Thông tin, Tồn kho, Ảnh. Tab XNK chưa có API: dựng ở đây bằng dữ liệu giả, nối thật khi làm `kho-hang.md`, việc 7. Kiểm: 1 kho, 2 kho, 50 dòng con, không có quyền xem kho, sản phẩm chưa có ảnh.

## Việc 4. Menu Sản phẩm, các mục phụ khóa

**Mở từ đâu:** menu trái, mở mục Sản phẩm.

**Hiện gì:** Danh sách sản phẩm, Danh mục, Thuộc tính (bấm được); rồi Thương hiệu, Nhà cung cấp, Lô sản phẩm, Thời gian lưu kho, Tồn kho, In mã vạch: chữ mờ, có ổ khóa, không bấm được. Gõ thẳng đường dẫn cũ cũng không mở ra màn làm dở.

**Bấm từng bước, khóa gì, khi lỗi:** không có gì thêm.

**API và cách kiểm:** không cần API. Kiểm trên máy tính và điện thoại.

## Việc 5. Tự kiểm trọn luồng

Bằng dữ liệu giả, ở 1512, 768 và 375:
1. Thêm sản phẩm 3 màu × 4 size, có ảnh → thấy ở danh sách → mở chi tiết → sửa giá một size → thêm một màu.
2. Tìm theo tên không dấu, theo mã, lọc danh mục, lọc Còn có thể bán.
3. Từ sản phẩm vừa thêm, sang Đơn hàng thêm đơn và tìm thấy nó.

## Việc 6. Nối API thật

- **Danh sách theo từng màu, size như Nhanh:** `listProducts` hiện trả theo sản phẩm cha (khoảng giá, tổng có thể bán), chưa có dòng con. Cần trả kèm các dòng con: mã, mã vạch, giá vốn, giá bán, 5 số tồn, trạng thái bán. Đo lại tốc độ.
- **Sắp xếp** theo Mã, Tên, Giá vốn, Giá bán, Tồn: chưa có (hiện luôn xếp theo sửa gần nhất). Lọc Còn tồn: chưa có đúng kiểu này.
- **Cột "Bán":** là trạng thái bán, đã có sẵn trong dữ liệu sản phẩm; không dùng số bán 30 ngày của máy chủ.
- **Giá vốn tự tính như Nhanh** (chủ shop 24/12; vùng tiền và kho: test trước, reviewer ĐẠT): tách hai số Giá nhập (gõ tay) và Giá vốn (máy chủ tính). Sau mỗi phiếu nhập: Giá vốn mới = (tồn trước khi nhập × Giá vốn cũ + số lượng nhập × giá của phiếu) / tồn sau khi nhập. Phiếu xuất không đổi Giá vốn. Sản phẩm chưa nhập kho lần nào thì Giá vốn để trống (thử lại 24/12: sản phẩm test gõ Giá nhập 100.000, chưa nhập kho, cột Giá vốn trống). **Máy chủ chưa có gì** (rà 24/12): chỉ có một cột `cost_price` gõ tay ở variant và `unit_cost` ở dòng phiếu; cần migration tách Giá nhập và Giá vốn. Ở module Sản phẩm dựng cột và ô Giá vốn bằng dữ liệu giả; phần tính nối thật khi làm việc 7 của `kho-hang.md`. **Chờ quyết** bốn ca của công thức (mục Rà 24/12 ở cuối tệp): chưa quyết thì không code phần tính.
- **Lọc theo trạng thái bán:** `listProducts` đã có tham số lọc `status`. Thiếu: khi không truyền gì thì bỏ sản phẩm Ngừng bán, như Nhanh; và trạng thái thứ tư "Hết hàng" (máy chủ mới có `draft`, `active`, `discontinued`). Ô tìm sản phẩm của phiếu nhập kho cũng không trả sản phẩm Ngừng bán (`kho-hang.md`, việc 2).
- **Giá vốn là số nhạy cảm:** hiện ai có quyền xem sản phẩm đều đọc được giá vốn. Chủ shop 23/12: giống Nhanh, tức người không có quyền "Xem giá nhập sản phẩm" thì máy chủ không trả giá nhập, giá vốn (không chỉ ẩn ở màn). Quyền này ghi ở `phan-quyen-bang-khop.md`, dòng "Xem giá nhập sản phẩm": tách từ `catalog.read`. Rủi ro: cho tới khi tách quyền, ai có `catalog.read` đều đọc được `costPrice`. Tách lúc nào: **chờ quyết** (mục Rà 24/12 ở cuối tệp).
- **Trạng thái sản phẩm:** máy chủ đang có nháp, đang bán, ngừng bán; đổi thành bốn tên của Nhanh (Mới, Đang bán, Ngừng bán, Hết hàng), sản phẩm Mới lên đơn được (mục Chưa rõ).
- **Danh mục:** số sản phẩm của từng danh mục và dòng tổng (việc 8). Rà 24/12: máy chủ không có Mã danh mục (chỉ có `slug`), trạng thái chỉ `active`, `archived`, `updateCategory` không đổi được trạng thái, chưa có API mở lại danh mục đã cất. Mã, Ẩn, Xóa làm thế nào: **chờ quyết** (mục Rà 24/12 ở cuối tệp).
- **Thuộc tính:** máy chủ chưa gắn thuộc tính theo danh mục và chưa cho sửa, xóa thuộc tính hay giá trị (đã đọc migration 0120 ngày 24/12: bảng thuộc tính không có cột danh mục, chỉ có quyền thêm). **Việc phải làm (chủ shop 24/12):** API sửa tên thuộc tính, sửa tên giá trị, xóa thuộc tính và giá trị chưa sản phẩm nào dùng; kèm migration cấp quyền sửa, xóa. Vùng database: test trước, reviewer ĐẠT. Rà 24/12: màu, size của sản phẩm con đang lưu là chữ tự do ở variant (`variants.color`, `variants.size`), không nối với bảng giá trị thuộc tính. Nối thế nào, đổi tên có đổi theo không, "đang dùng" đếm theo đâu: **chờ quyết** (mục Rà 24/12 ở cuối tệp).
- **Tab XNK và đường mở lịch sử nhập xuất từ danh sách:** dùng API từng lần nhập xuất của `kho-hang.md`, việc 7. API đó làm ở module Kho; ở module Sản phẩm chỉ dựng bằng dữ liệu giả.
- Tồn, giá là vùng rủi ro: viết test trước, agent `reviewer` ĐẠT rồi mới commit. Test chạy trên GitHub, hỏi chủ shop trước khi đẩy.

---

## Việc 7. Xóa sản phẩm, Đã xóa (làm, chủ shop 23/12 tối); Đổi trạng thái nhiều sản phẩm (khóa)

Mở khóa phần Xóa và Đã xóa: log sản phẩm của Nhanh có 39 lần "Xóa sản phẩm" (gần nhất 12/12), và máy chủ CRM đã có sẵn API. Đổi trạng thái nhiều sản phẩm một lượt: chưa có bằng chứng shop dùng, để khóa.

**Mở từ đâu:** menu dòng → Xóa. Tích nhiều dòng → Thao tác → Đổi trạng thái sản phẩm, Xóa các dòng đã chọn: hai mục này hiện, khóa.

**Hiện gì:** hộp hỏi lại có ảnh, tên, số còn tồn. Danh sách thêm tab Đã xóa: Ảnh, Mã, Tên, Ngày xóa, nút Khôi phục.

**Bấm từng bước:** Xóa → hỏi lại → sản phẩm vào Đã xóa, website gỡ xuống. Khôi phục được trong 30 ngày. Đơn cũ vẫn xem được sản phẩm. Mã vẫn giữ chỗ, chưa dùng lại được.

**Khóa gì:** Đổi trạng thái nhiều sản phẩm (7b), Xóa nhiều dòng. **Khi lỗi:** quá 30 ngày → báo không khôi phục được.

**API và cách kiểm:** `deleteProduct`, `restoreProduct`, `listDeletedProducts` đã có. Đổi trạng thái nhiều sản phẩm: gọi `updateProduct` từng cái. Kiểm: sản phẩm còn tồn, đang nằm trong đơn chưa giao, vừa bị người khác sửa.

## Việc 8. Danh mục (làm, chủ shop 23/12 tối)

Chủ shop: luồng nghiệp vụ giống Nhanh, có thể làm thông minh hơn nhưng phải quản lý được như Nhanh. Màn của Nhanh đã xem lại tối 23/12 (danh sách, menu dòng, form thêm): khớp bản chép ở `docs/luong-nhanh/san-pham.md`.

**Mở từ đâu:** menu Sản phẩm → Danh mục; nút thêm nhanh cạnh ô Danh mục ở form sản phẩm.

**Hiện gì,** như Nhanh:
- Tab Danh mục sản phẩm; Danh mục nội bộ (khóa, trên Nhanh 0 dòng).
- Lọc Tên, Mã. Nút Thêm mới; Nhập excel (khóa). Nút Thao tác: Đổi trạng thái; Xuất dữ liệu, Xoá cache, Xóa nhiều dòng (khóa).
- Bảng dạng cây, danh mục con thụt vào dưới danh mục cha: #, Tên, Mã, Ảnh (khóa), Icon (khóa), Trạng thái, Thứ tự (sửa ngay tại dòng), Số SP (bấm ra danh sách sản phẩm đã lọc theo danh mục đó), menu. Cuối bảng có dòng Tổng số SP. Shop đang có 14 danh mục, hai cấp.
- Popup Thêm, Sửa, các ô theo thứ tự của Nhanh: Trạng thái (Hoạt động, Ẩn), Tên*, Mã*, Danh mục cha, Thứ tự. Có chỗ nhưng khóa: Hiển thị trang chủ, Mô tả, Tag website, ba ô Meta tag, Ảnh, Icon, Mô tả chi tiết.

**Bấm từng bước:**
1. Thêm mới → nhập Tên, Mã, chọn Danh mục cha (nếu là danh mục con) → Lưu → danh mục hiện đúng chỗ trong cây và chọn được ngay ở form sản phẩm.
2. Menu dòng → Thêm danh mục con → popup mở với Danh mục cha điền sẵn.
3. Menu dòng → Sửa → đổi tên, mã, cha, trạng thái → Lưu. Gõ số vào ô Thứ tự rồi Lưu để sắp lại.
4. Đổi trạng thái sang Ẩn → danh mục không chọn được cho sản phẩm mới; sản phẩm đang thuộc danh mục giữ nguyên.
5. Menu dòng → Xóa → hỏi lại.

**Khóa gì:** trong menu dòng: Up ảnh, Up icon, Link trên website, Chuyển sản phẩm sang danh mục khác, Gỡ sản phẩm thuộc danh mục (hai mục cuối cần máy chủ làm hàng loạt, chưa có). Các ô và nút khóa đã ghi ở trên.

**Khi lỗi:** trùng Mã → đỏ dưới ô. Danh mục còn sản phẩm hoặc còn danh mục con → không cho xóa, nói còn bao nhiêu. Chọn chính nó hoặc con của nó làm cha → chặn.

**API và cách kiểm:** `listCategories`, `createCategory`, `updateCategory`, `archiveCategory`. "Xóa" ở CRM là cất đi, chưa có nút lấy lại. Thiếu: số SP mỗi danh mục, dòng tổng (việc 6). Trên Nhanh, thuộc tính và khối Tạo sản phẩm con chỉ hiện sau khi chọn danh mục; chỗ gắn là **ô Danh mục ở đầu form thuộc tính** (đã kiểm tối 23/12): để trống thì thuộc tính hiện ở mọi danh mục; Màu sắc của shop đang để trống và vẫn hiện ở Sơ mi nữ. Máy chủ CRM có gắn thuộc tính theo danh mục hay không: kiểm ở việc 6; chưa có thì mọi thuộc tính hiện ở mọi danh mục, đúng cách shop đang để. Kiểm: hai cấp như shop đang dùng, ba cấp, tên dài, 0 sản phẩm, danh mục đang Ẩn.

## Việc 9. Thuộc tính (làm, chủ shop 23/12 tối)

Mở khóa: không thêm được màu, size mới thì không tạo được sản phẩm có màu chưa có. Form thuộc tính của Nhanh (xem tối 23/12), theo thứ tự: Danh mục, Nhóm thuộc tính, Thuộc tính cha, Tên thuộc tính*, Mã thuộc tính* (viết liền không dấu), Đơn vị, Thứ tự, Mô tả, công tắc Phải nhập, công tắc Có thể tìm kiếm (bật sẵn); lưu xong chọn Tiếp tục thêm hoặc Hiện danh sách thuộc tính. Máy chủ đã có API xem, thêm thuộc tính, thêm giá trị; Sửa, Xóa thì chưa có: phải làm ở việc 6 (chủ shop 24/12).

**Mở từ đâu:** menu Sản phẩm → Thuộc tính.

**Hiện gì:** tab Thuộc tính, Nhóm thuộc tính (khóa). Cột ID, Tên, Giá trị (số lượng), Mã, Thứ tự. Bấm một thuộc tính → popup danh sách giá trị.

**Bấm từng bước:** Thêm mới → Tên, Mã → Lưu. Mở thuộc tính → thêm giá trị. **Sửa** (Nhanh có ở menu dòng; chủ shop 24/12: phải làm): đổi tên thuộc tính, đổi tên một giá trị → Lưu → tên mới hiện ở mọi sản phẩm đang dùng, để gõ sai tên màu thì sửa lại được. **Xóa** (Nhanh có ở menu dòng): xóa được thuộc tính hoặc giá trị chưa sản phẩm nào dùng; đang dùng thì chặn và nói đang dùng ở bao nhiêu sản phẩm. Nhanh xử lý ra sao khi xóa cái đang dùng thì chưa biết, vì không được bấm xóa trên Nhanh; chặn là cách không làm mất dữ liệu.

**Khóa gì:** ô Danh mục (máy chủ chưa gắn thuộc tính theo danh mục; để trống nghĩa là hiện ở mọi danh mục, đúng cách shop đang để trên Nhanh), Nhóm thuộc tính, Bắt buộc nhập, Tìm kiếm, Đơn vị, Mô tả, Thuộc tính cha, Nhập excel.

**Khi lỗi:** giá trị trùng → báo ngay dưới ô.

**API và cách kiểm:** `listAttributes`, `createAttribute`, `addAttributeValue`. Thiếu, phải làm ở việc 6: sửa tên thuộc tính, sửa tên giá trị, xóa khi chưa dùng. Trong lúc máy chủ chưa xong thì Sửa, Xóa hiện khóa. Kiểm: thuộc tính 87 giá trị như Màu sắc của shop.

## Việc 10 (khóa, để sau). Nhà cung cấp

**Mở từ đâu:** menu Sản phẩm → Nhà cung cấp.

**Hiện gì:** tab Nhà cung cấp, Sản phẩm nhà cung cấp (khóa). Cột Mã (khóa), Tên, Loại (khóa), Điện thoại, Ghi chú, Trạng thái. Popup: Trạng thái, Tên*, SĐT, Ghi chú.

**Bấm từng bước:** Thêm mới → Lưu → chọn được ở phiếu Nhập kho. Xóa → vào Đã xóa, khôi phục trong 30 ngày.

**Khóa gì:** Email, Địa chỉ, Mã số thuế, Loại, CCCD, thông tin ngân hàng.

**Khi lỗi:** còn phiếu nhập chưa lưu xong dùng nhà cung cấp này → không cho xóa.

**API và cách kiểm:** `listSuppliers`, `createSupplier`, `updateSupplier`, `deleteSupplier`, `restoreSupplier`, `listDeletedSuppliers`. Kiểm: xóa khi đang có phiếu nháp, tên trùng.

## Việc 11 (khóa, để sau). Nhập từ Excel, Xuất dữ liệu

**Mở từ đâu:** Thêm mới ▾ → Nhập từ file; Thao tác → Xuất dữ liệu.

**Hiện gì:** popup 3 bước: tải tệp mẫu, chọn tệp, xem kết quả kiểm (dòng nào mới, dòng nào lỗi và vì sao).

**Bấm từng bước:** chọn tệp → máy kiểm → xem trước → Áp dụng. Chưa bấm Áp dụng thì chưa có gì đổi.

**Khóa gì:** Excel combo. **Khi lỗi:** sai cột → nói thiếu cột nào. Có dòng lỗi → ghi số dòng.

**API và cách kiểm:** `getCatalogImportTemplate`, `createCatalogImport`, `getCatalogImport`, `applyCatalogImport`. Xuất dữ liệu: chưa có API. Kiểm: tệp 500 dòng, trùng mã, sai kiểu giá.

## Việc 12 (khóa, để sau). In mã vạch

**Mở từ đâu:** menu Sản phẩm → In mã vạch; menu dòng; sau khi lưu sản phẩm hoặc phiếu nhập.

**Hiện gì,** 3 khối như Nhanh: Sản phẩm tự chọn (sản phẩm, số tem); Cấu hình in tem (loại mã, tên shop, mã, tên, giá, giá cũ, số dòng tên, thứ tự, lề); Chọn khổ giấy, kèm bản xem trước.

**Bấm từng bước:** chọn sản phẩm và số tem → chọn khổ giấy → xem trước → In. Không đổi tồn.

**Khóa gì:** chưa quyết. **Khi lỗi:** tên dài quá tem → cắt gọn, xem trước thấy ngay.

**API và cách kiểm:** dùng dữ liệu sản phẩm có sẵn, vẽ mã vạch bằng `code128.ts` đã có; EAN13 và QR phải làm thêm. Nơi lưu cấu hình tem: chưa có. Kiểm: in thử lên giấy tem thật và quét lại.

## Việc 13. Tab Website của sản phẩm

**Chủ shop duyệt 28/12/2026.** Website mới lấy sản phẩm từ CRM, nên mô tả và bài viết khách đọc phải gõ ở đây.

**Ví dụ:** áo mới về, nhân viên thêm sản phẩm, nhập tồn. Sản phẩm ở trạng thái Mới: lên đơn được, khách chưa thấy trên web. Viết xong mô tả, có ảnh thì bấm **Hiện lên website**; sản phẩm sang Đang bán và khách mua được.

**Mở từ đâu:** popup Thêm, Sửa → tab Website. Chi tiết sản phẩm → tab Website (chỉ xem, có nút Sửa).

**Hiện gì:**
- **Tình trạng trên website**, theo đúng ô Trạng thái ở tab Thông tin cơ bản, không có công tắc thứ hai:

  | Trạng thái | Trên website |
  |---|---|
  | Mới | Khách không thấy |
  | Đang bán | Khách thấy và mua được |
  | Hết hàng, Ngừng bán | Khách không mua được |

- **Mô tả ngắn:** tối đa 1.000 ký tự, có đếm chữ.
- **Bài viết chi tiết:** ghép từ bốn loại khối: đoạn văn, tiêu đề, danh sách, ảnh có chú thích. Kéo đổi thứ tự. Tối đa 200 khối.
- Nút **Xem trên website**, mở trang sản phẩm (chỉ khi đang hiện).

**Bấm từng bước:**
1. Gõ mô tả, thêm khối bài viết → Lưu.
2. Bấm **Hiện lên website** → CRM kiểm: có màu và size đang bán, giá lớn hơn 0, có ảnh đã xử lý xong, có danh mục. Đủ thì sang Đang bán; thiếu thì liệt kê đúng thứ thiếu.
3. Bấm **Ẩn khỏi website** → về Mới. Đơn cũ không đổi, nhân viên vẫn lên đơn được.
4. Đổi ô Trạng thái sang Đang bán ở tab Thông tin cơ bản cũng đi qua bước kiểm này, để không có hai đường cho hai kết quả.

**Khóa gì:** Meta title, description, keywords; Tags; UpSale; Video; Tên khác; Giá cũ; Thứ tự; Hiển thị trang chủ, SP mới, SP hot; Đặc điểm nổi bật; Khuyến mại. Sản phẩm mở xem trên Nhanh 28/12 để trống các ô này.

**Khi lỗi:** khối trống hoặc quá dài → đỏ đúng khối đó. Ảnh đang xử lý → "Ảnh đang xử lý, thử lại sau ít phút". Người khác vừa sửa → báo, tải lại, giữ bài đang gõ. Đóng khi chưa lưu → hỏi "Bỏ thay đổi?".

**Quyền:** sửa mô tả, bài viết theo quyền sửa sản phẩm. Hiện, ẩn đang chỉ tài khoản chủ có (`catalog.launch.publish`); đề xuất: ai sửa được sản phẩm thì làm được.

**API và cách kiểm:** `updateProduct` (`description`, `article`), `publishProducts`, `unpublishProducts`; ô soạn bài dùng lại luật ở `articleRules.ts`. **Máy chủ phải sửa hai chỗ:**
- Bỏ điều kiện "phải có nhãn" khi hiện lên website (`no_tag`): shop không dùng nhãn thì mọi sản phẩm đều bị chặn.
- Đổi trạng thái sang Đang bán qua `updateProduct` hiện không kiểm điều kiện; phải kiểm giống `publishProducts`. Sản phẩm đang bán sẵn không bị ảnh hưởng.

Kiểm: bài có 10 ảnh; bài trống; thiếu từng điều kiện; ẩn sản phẩm đang có trong giỏ khách; mở website xem đúng bài vừa lưu; màn 1512 và 375.

## Việc 14 (khóa, để sau). Các màn máy chủ chưa có gì

Hiện đúng chỗ, có ổ khóa. Cột, bộ lọc, nút đã chép ở `docs/luong-nhanh/san-pham.md`, khi mở khóa thì làm theo đó.

| Màn, ô | Vì sao khóa |
|---|---|
| Danh mục nội bộ, VAT, Combo, IMEI, Bảo hành | Máy chủ chưa có chỗ lưu |
| Lô sản phẩm | 0 dòng trên Nhanh, máy chủ chưa có |
| Thời gian lưu kho, Tồn kho (mỗi kho một cột) | Chưa có API; tồn từng sản phẩm đã xem được ở việc 3 |
| Lịch sử sửa xóa (màn chung) | Nhật ký thao tác đã có; lịch sử của từng sản phẩm ở việc 15 |
| Set lại SP hot, new, cha con; Giá theo chi nhánh; Khuyến mại từ dòng | Máy chủ chưa có |

## Việc 15. Mở khóa thông tin sản phẩm (chủ shop duyệt 02/01/2027)

**Mở từ đâu:** tab Thông tin, Khuyến mại, Lịch sử sửa của chi tiết sản phẩm; form Thêm, Sửa sản phẩm; menu Sản phẩm > Thương hiệu.

**Hiện gì:**
- Chi tiết: Mã vạch, Thương hiệu, Loại (chỉ có "Sản phẩm"), Nhà cung cấp, Người tạo, Đơn vị tính, Ngày tạo, Giá sỉ. Chưa có thì "—".
- Khuyến mại: Chương trình, Loại (Giảm giá, Flash sale), Mức giảm hay giá, Thời gian, Trạng thái. Chỉ xem. Mã giảm giá áp cho cả đơn nên không có ở đây.
- Lịch sử sửa: Thời gian, Người sửa, Thao tác, Trường đã sửa (200 lần mới nhất, cả sản phẩm con). Không có giá trị cũ, mới.
- Thương hiệu: lọc Tên, Mã, Trạng thái; cột Tên, Mã, Số SP, Thứ tự, Ghi chú, Trạng thái.

**Bấm từng bước:** form sản phẩm có ô Mã vạch, Thương hiệu, Nhà cung cấp, Giá sỉ. Thương hiệu: Thêm mới, Sửa, Xóa; còn sản phẩm gắn thì không xóa được.

**Bỏ:** bảng Kênh bán, tab API. Ở Thương hiệu: thương hiệu cha, ảnh, bài viết, 3 ô meta (web mới không có trang thương hiệu). VAT, IMEI, Combo, ô SEO vẫn khóa.

**Khi lỗi:** mã vạch trùng → báo ở ô Mã vạch. Thương hiệu trùng tên, mã → báo ở form. Người khác vừa sửa → tải lại.

**Quyền:** Giá sỉ cần `catalog.wholesale.read`; Lịch sử sửa cần `catalog.log.read` (như Nhanh, chỉ chủ); Khuyến mại cần `promotion.read`; ghi thương hiệu cần `catalog.brand.manage`. Thiếu quyền thì ẩn.

**API và cách kiểm:** migration `0925`, `0926`; `listBrands`, `createBrand`, `updateBrand`, `deleteBrand`, `listProductHistory`, `listProductPromotions`, trường mới ở `getProduct`, `createProduct`, `updateProduct`. Người tạo lấy từ nhật ký lúc tạo; sản phẩm nạp thẳng từ Nhanh thì trống. Test: `TestBrandAPI`, `TestProductDetailsAPI`, `TestProductPromotionsAPI`, `TestProduct_Details`, `TestBrand_WriteAndDelete`.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Trạng thái sản phẩm | **Chủ shop chốt 23/12 (tối): giống Nhanh, không có trạng thái "Nháp".** Bốn trạng thái: Mới (mặc định khi thêm), Đang bán, Ngừng bán, Hết hàng. Sản phẩm Mới vẫn lên đơn và bán bình thường, như trên Nhanh (mẫu đã mở tối 23/12 đang Mới, tồn 45, đang giao 30). Máy chủ CRM đang có nháp, đang bán, ngừng bán: đổi cho khớp ở việc 6, và phải kiểm sản phẩm Mới lên đơn được. Việc hiện lên website là chuyện riêng của tab Website (việc 13), không gắn vào chữ "Mới" |
| Nhanh có cả Giá nhập và Giá vốn (tự tính); CRM chỉ có một số, gõ tay | **Chủ shop 23/12:** giống Nhanh; cái quan trọng thì làm, không thì hiện khóa. Nhanh có hai số: Giá nhập gõ tay, Giá vốn tự tính. Đề xuất của phiên rà soát: đây là mục quan trọng vì Lợi nhuận ở Tổng quan và Báo cáo tính từ giá vốn; **Chốt 24/12:** form chỉ có ô Giá nhập (form của Nhanh không có ô Giá vốn); Giá vốn chỉ hiện, không gõ. **Chủ shop 24/12 (tối): làm giống Nhanh.** Đã thử trên Nhanh bằng sản phẩm test: lúc mới tạo, gõ Giá nhập 100.000 thì Giá vốn vẫn để trống; nhập kho 10 cái giá 100.000 rồi 10 cái giá 200.000 thì Giá vốn hiện 150.000. Tức Giá vốn là giá bình quân của hàng đã nhập kho, không phải số Giá nhập gõ tay. CRM: Giá nhập gõ tay; Giá vốn do máy chủ tự tính theo cách của Nhanh sau mỗi phiếu nhập (việc máy chủ vùng tiền, việc 6; công tắc "Cập nhật giá nhập sản phẩm theo giá nhập lần này" ở `kho-hang.md` khóa cho tới khi việc giá vốn tự tính của máy chủ xong, rồi mở). **Đã thử đủ 24/12:** nhập thêm 30 cái giá 300.000 thì Giá vốn 240.000 (bình quân theo số lượng, không theo số lần nhập); xuất 10 cái rồi nhập 10 cái giá 500.000 thì Giá vốn 292.000. **Công thức:** sau mỗi phiếu nhập, Giá vốn mới = (tồn trước khi nhập × Giá vốn cũ + số lượng nhập × giá của phiếu nhập) / tồn sau khi nhập; phiếu xuất không làm đổi Giá vốn (đã thử: xuất thêm 10 cái, Giá vốn vẫn 292.000). Giá nhập của sản phẩm vẫn là 100.000 suốt các lần nhập, vì công tắc "Cập nhật giá nhập" để tắt |
| Nhân viên bán hàng có được thấy giá vốn không | **Chủ shop 23/12:** giống Nhanh. Bảng quyền của Nhanh (`docs/luong-nhanh/phan-quyen.md`, dòng "Xem giá nhập sản phẩm"): chỉ NV thu mua, Thủ kho, Giám đốc có; NV bán hàng không thấy. Thiếu quyền thì ẩn |
| Cột "Bán" của Nhanh là gì | **Đã xem Nhanh 24/12:** là biểu tượng trạng thái bán, không phải số đã bán. Bản trước ghi "số bán 30 ngày" là sai, đã sửa ở việc 1 và việc 6 |
| Phân trang của Nhanh đếm theo dòng con hay sản phẩm cha | **Đã xem Nhanh 24/12:** Nhanh đếm mọi dòng, cha lẫn con (trang đầu 50 dòng gồm 42 dòng con và 8 dòng cha), dòng con đứng trên dòng cha, nên một sản phẩm có thể bị cắt giữa hai trang. CRM đếm theo sản phẩm cha và để dòng cha ở trên: khác về cách bày, không đổi nghiệp vụ |
| Bộ lọc trong "Tất cả bộ lọc" của Nhanh | **Đã mở xem 24/12:** 24 ô, ghi ở việc 1 |

## Rà 24/12: đã chốt và còn chờ

Chỗ nào ở trên còn ghi "chờ quyết" thì đáp án nằm ở đây. Căn cứ ghi trong ngoặc: Nhanh (đã xem), luật (luật chủ shop đã chốt), kỹ thuật (phiên rà tự chốt, không đổi thứ chủ shop thấy).

**Đã chốt:**
- **Màu, size và bảng Thuộc tính** (kỹ thuật): thuộc tính mã `color` và `size` là danh sách để chọn; variant vẫn lưu chữ. Đổi tên một giá trị thì máy chủ đổi luôn `variants.color`, `variants.size` đang mang tên cũ, trong cùng một transaction. "Đang dùng" là còn variant chưa xóa mang giá trị đó, hoặc sản phẩm cha đang gắn nó.
- **Giá vốn bình quân, bốn ca** (kỹ thuật, theo công thức Nhanh đã thử; bốn ca này chưa thử trên Nhanh): tồn trước khi nhập bằng 0 hoặc âm thì Giá vốn mới bằng giá của phiếu nhập; "tồn" là tổng tồn mọi kho, mỗi sản phẩm con một Giá vốn; sửa hay xóa phiếu nhập thì tính lại từ các phiếu nhập còn lại theo thứ tự ngày; dòng nhập không có giá thì không đổi Giá vốn, form điền sẵn Giá nhập nên ít gặp.
- **Danh mục** (luật: máy chủ chưa có thì khóa): ô Mã dùng `slug` sẵn có; ô Trạng thái Hoạt động, Ẩn hiện khóa; Xóa là cất đi (`archiveCategory`), bị chặn khi còn danh mục con hoặc sản phẩm đang bán, đúng như máy chủ.
- **Quyền "Xem giá nhập sản phẩm":** tách ngay khi nối API Sản phẩm (việc 6), không chờ module Phân quyền (luật: chủ shop 23/12 chốt nhân viên bán hàng không thấy giá nhập).
- **Ô lọc Nhãn ở danh sách:** giữ khóa (luật).
- **Sản phẩm chỉ có size:** đợt 1 form bắt chọn đủ Màu và Size, báo đỏ dưới ô; ca chỉ có size để sau (kỹ thuật: máy chủ bắt có màu).

**Xem lại Nhanh ở bước 2 của module (chỉ xem), không cần chủ shop:**
- Đường mở lịch sử nhập xuất từ danh sách sản phẩm: đã xem lại 24/12, bấm **Mã**; bấm Tên thì mở popup chi tiết. Khi chưa có màn Kho, CRM mở tab XNK của popup, lọc đúng dòng đó.

**Còn chờ chủ shop:** không.
