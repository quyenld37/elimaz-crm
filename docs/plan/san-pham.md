# Plan module Sản phẩm

Trạng thái: **chờ chủ shop duyệt** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/san-pham.md`. Giao diện: `DESIGN.md`. Quy ước chung cho mọi module (khóa, bảng, popup, lỗi): `docs/plan/tong.md`.

**Mục tiêu:** tìm một sản phẩm, thấy ngay giá và còn bao nhiêu cái ở từng màu, từng size; thêm và sửa sản phẩm trong một popup.

**Phạm vi luồng chính** (chủ shop chốt 20/12): danh sách, thêm, sửa, xem tồn theo từng màu và size. Phần còn lại của Nhanh vẫn hiện, có ổ khóa.

**Cách làm:** dựng màn mới ở `console/src/screens/products/`, dùng lại bảng, popup, bộ lọc của màn Đơn hàng và luật đã có (`productRules.ts`, `editRules.ts`, `imageRules.ts`).

## Tiến độ

Phần A, dữ liệu giả:

- [ ] 1. Danh sách, bộ lọc, phân trang
- [ ] 2. Thêm sản phẩm, sửa sản phẩm
- [ ] 3. Chi tiết sản phẩm: Thông tin, Tồn kho, Ảnh
- [ ] 4. Menu Sản phẩm, các mục phụ khóa
- [ ] 5. Tự kiểm trọn luồng → chủ shop chốt giao diện

Phần B:

- [ ] 6. Nối API thật

**Để sau, đang khóa:**

- [ ] 7. Xóa, Đã xóa, Đổi trạng thái nhiều sản phẩm
- [ ] 8. Danh mục
- [ ] 9. Thuộc tính
- [ ] 10. Nhà cung cấp
- [ ] 11. Nhập từ Excel, Xuất dữ liệu
- [ ] 12. In mã vạch
- [ ] 13. Tab Website của sản phẩm
- [ ] 14. Các màn máy chủ chưa có gì

## Từng mục của Nhanh: làm hay khóa

| Mục của Nhanh | CRM | Ghi chú |
|---|---|---|
| Danh sách, bộ lọc, cột tồn | Làm | Việc 1 |
| Thêm mới, Sửa: thông tin cơ bản, giá, ảnh, sản phẩm con | Làm | Việc 2 |
| Chi tiết: Thông tin, Tồn kho, Ảnh | Làm | Việc 3 |
| Chi tiết: Khuyến mại, Website, Lịch sử sửa, XNK, API | Khóa | |
| Menu dòng: Sửa | Làm | |
| Menu dòng: Khuyến mại, Xem trên website, Xóa | Khóa | Xóa: việc 7 |
| Nhập file, Xuất, Excel combo, In mã vạch, Đổi trạng thái, Set SP hot, new, cha con, Gắn nhãn, Gỡ nhãn, Xóa nhiều, Giá theo chi nhánh, Cập nhật danh mục | Khóa | |
| Danh mục, Thuộc tính, Nhà cung cấp | Khóa | Việc 8, 9, 10. Trong form vẫn chọn được từ danh sách có sẵn |
| Thương hiệu, Lô, Thời gian lưu kho, Tồn kho, In mã vạch, Lịch sử sửa xóa | Khóa | Việc 12, 14 |

Không mục nào bị bỏ.

---

## Việc 1. Danh sách, bộ lọc, phân trang

**Mở từ đâu:** menu trái "Sản phẩm".

**Hiện gì,** từ trên xuống:
- Tiêu đề, nút **Thêm mới ▾** góc phải: Thêm sản phẩm; Nhập từ file (khóa); Nhập từ Excel sản phẩm Combo (khóa).
- Tab: Sản phẩm; Lịch sử sửa xóa (khóa).
- Một hàng bộ lọc: Cửa hàng, ID, Tên/mã sản phẩm, Danh mục, Tồn (Còn tồn, Còn có thể bán), nút Lọc thêm (Trạng thái, Nhãn), nút Thao tác ▾ và nút Cột.
- Bảng, cột theo thứ tự của Nhanh: ô tích, Ảnh, Mã vạch, Mã, Tên, Giá vốn, Giá bán, Tồn, Đang giao hàng, Tồn trong kho, Tạm giữ, Có thể bán, Bán, menu.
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
- **Thông tin** (trái): Tên*, Loại sản phẩm (chỉ "Sản phẩm", các loại khác khóa), Mã sản phẩm*, Trạng thái, Danh mục, Nhãn, Chiều dài, rộng, cao (cm), Khối lượng (gram). Có chỗ nhưng khóa: Đơn vị tính, Mã vạch chung, Sản phẩm cha (CRM tạo màu, size ngay trong sản phẩm nên không cần chọn cha), Danh mục nội bộ, Thương hiệu, Lấy số lượng đến số thập phân; nút thêm nhanh danh mục, nhãn.
- **Giá** (phải): Giá nhập, Giá bán lẻ; Giá bán sỉ, VAT, Giá đã gồm VAT, Danh mục ngành nghề, Thuế, Giảm VAT (khóa). Có hai ô "Đặt giá cho mọi dòng" để khỏi gõ từng size.
- **Ảnh** (phải): tải ảnh lên, kéo đổi thứ tự, gắn ảnh vào màu. Tối đa 50 ảnh.
- **Thuộc tính:** chọn giá trị từ danh sách có sẵn của shop (Chất liệu vải, Form dáng…). Tạo thuộc tính mới: khóa.
- **Sản phẩm con:** chọn các màu, chọn các size → bảng tự sinh mỗi màu × size một dòng: Màu, Size, Mã, Mã vạch, Giá nhập, Giá bán, Trạng thái. Mã gợi ý sẵn "MÃ-MÀU-SIZE", sửa được. Mã vạch để trống thì máy tự sinh.
- **Tồn đầu:** khóa, ghi "Nhập tồn bằng phiếu Nhập kho" kèm link sang Nhập kho.
- Chân popup đứng yên: Hủy, Lưu. Lưu xong hỏi đi tiếp như Nhanh: Thêm mới, Danh sách sản phẩm; In mã vạch (khóa).

**Bấm từng bước, thêm mới:**
1. Nhập tên, mã, danh mục.
2. Chọn màu, chọn size → bảng sản phẩm con hiện ra.
3. Đặt giá nhập, giá bán cho mọi dòng, sửa riêng dòng nào khác giá.
4. Tải ảnh, gắn ảnh vào màu.
5. Lưu → toast "Đã thêm sản phẩm", danh sách có dòng mới, tồn bằng 0.

**Sửa thì khác gì:**
- **Mã sản phẩm cha không đổi được** sau khi lưu; mã, mã vạch của từng dòng con thì đổi được.
- Đổi giá bán chỉ áp cho đơn tạo sau, đơn cũ giữ giá cũ. Đổi giá vốn thì **số lợi nhuận của đơn cũ cũng đổi theo**, vì đơn không lưu giá vốn lúc bán; dưới ô có một dòng nhắc.
- Màu, size đã lưu không xóa được, chỉ chuyển Ngừng bán.

**Khóa gì:** đã ghi ở từng khối. Mô tả, bài viết nằm ở tab Website (việc 13).

**Khi lỗi:** thiếu tên, mã, giá → đỏ dưới ô, nói cách sửa. Trùng mã hoặc mã vạch → chỉ đúng dòng trùng. Người khác vừa sửa → báo và cho tải lại, không đè. Ảnh hỏng, quá nặng → báo ở đúng ảnh đó, không mất các ô đã nhập. Đóng khi chưa lưu → hỏi "Bỏ thay đổi?".

**API và cách kiểm:** `createProduct`, `updateProduct`, `addVariant`, `updateVariant`, `reorderProductVariants`, `setProductClassification`, `createUpload`, `completeUpload`, `attachProductImage`, `reorderProductImages`, `setProductImageColor`, `deleteProductImage`, `listAttributes`, `listTags`: đủ.
Kiểm: 1 màu 1 size, 10 màu × 5 size, chỉ có size, giá khác nhau theo size, trùng mã, mất mạng giữa lúc lưu, hai người cùng sửa.

## Việc 3. Chi tiết sản phẩm

**Mở từ đâu:** bấm một dòng ở danh sách. Popup trên danh sách.

**Hiện gì:** đầu popup có ảnh, tên, mã, trạng thái, nút Sửa, nút Thao tác ▾. Tab theo thứ tự của Nhanh:
- **Thông tin:** Trạng thái, Tên, Mã, Danh mục, Khối lượng, Kích thước; Giá nhập, Giá vốn, Giá bán (kèm % lãi); bên phải là Nhãn. Dưới là bảng sản phẩm con: Mã vạch, Mã, Tên, Giá bán, Tồn, Đang giao hàng, Tồn trong kho, Tạm giữ, Có thể bán; nút Thêm sản phẩm con (mở popup sửa,
  đúng khối Sản phẩm con).
- **Tồn kho:** mỗi kho một dòng: Kho, Tồn, Lỗi, Đang giao hàng, Tồn trong kho, Tạm giữ, Có thể bán. Chọn được một màu, size hoặc cả sản phẩm.
- **Ảnh:** ảnh theo từng màu, bấm xem lớn.
- Khuyến mại, Website, Lịch sử sửa, XNK, API: khóa.

**Bấm từng bước:** mở → xem tab Thông tin → bấm Tồn kho để xem từng kho → đóng. Chỉ xem, không đổi gì.

**Khóa gì:** các tab trên; Mã vạch chung, Thương hiệu, Loại, Nhà cung cấp, Đơn vị tính, Người tạo, Ngày tạo, Giá sỉ, bảng Kênh bán; trong Thao tác: In mã vạch, Sửa trên website, Chia thuộc tính; các cột Đang xuất chuyển kho, Chờ nhập, Tạm giữ linh kiện, Bảo hành, Đặt trước; link Tìm đơn hàng đang chuyển, tạm giữ.
Các mục "Tính lại số…" của Nhanh cũng khóa: CRM tính tồn từ sổ kho nên không cần, nhưng chưa bỏ khi bạn chưa đồng ý.

**Khi lỗi:** sản phẩm vừa bị người khác xóa → một câu, đóng popup, tải lại danh sách.

**API và cách kiểm:** `getProduct`, `getProductClassification`, `listBalances`: đủ cho các mục làm. Kiểm: 1 kho, 2 kho, 50 dòng con, không có quyền xem kho, sản phẩm chưa có ảnh.

## Việc 4. Menu Sản phẩm, các mục phụ khóa

**Mở từ đâu:** menu trái, mở mục Sản phẩm.

**Hiện gì:** Danh sách sản phẩm (bấm được); rồi Danh mục, Thuộc tính, Thương hiệu, Nhà cung cấp, Lô sản phẩm, Thời gian lưu kho, Tồn kho, In mã vạch: chữ mờ, có ổ khóa, không bấm được. Gõ thẳng đường dẫn cũ cũng không mở ra màn làm dở.

**Bấm từng bước, khóa gì, khi lỗi:** không có gì thêm.

**API và cách kiểm:** không cần API. Kiểm trên máy tính và điện thoại.

## Việc 5. Tự kiểm trọn luồng

Bằng dữ liệu giả, ở 1512, 768 và 375:
1. Thêm sản phẩm 3 màu × 4 size, có ảnh → thấy ở danh sách → mở chi tiết → sửa giá một size → thêm một màu.
2. Tìm theo tên không dấu, theo mã, lọc danh mục, lọc Còn có thể bán.
3. Từ sản phẩm vừa thêm, sang Đơn hàng thêm đơn và tìm thấy nó.

## Việc 6. Nối API thật

- **Danh sách theo từng màu, size như Nhanh:** `listProducts` hiện trả theo sản phẩm cha (khoảng giá, tổng có thể bán), chưa có dòng con. Cần trả kèm các dòng con: mã, mã vạch, giá vốn, giá bán, 5 số tồn, số đã bán. Đo lại tốc độ.
- **Sắp xếp** theo Mã, Tên, Giá vốn, Giá bán, Tồn: chưa có (hiện luôn xếp theo sửa gần nhất). Lọc Còn tồn: chưa có đúng kiểu này.
- **Số "Bán":** máy chủ có số bán 30 ngày; Nhanh không ghi rõ kỳ (xem Chưa rõ).
- **Giá vốn là số nhạy cảm:** hiện ai có quyền xem sản phẩm đều đọc được giá vốn. Có cần giấu với nhân viên bán hàng không: xem Chưa rõ.
- Tồn, giá là vùng rủi ro: viết test trước, agent `reviewer` ĐẠT rồi mới commit. Test chạy trên GitHub, hỏi chủ shop trước khi đẩy.

---

## Việc 7 (khóa, để sau). Xóa, Đã xóa, Đổi trạng thái nhiều sản phẩm

**Mở từ đâu:** menu dòng → Xóa; tích nhiều dòng → Thao tác → Đổi trạng thái sản phẩm, Xóa các dòng đã chọn.

**Hiện gì:** hộp hỏi lại có ảnh, tên, số còn tồn. Danh sách thêm tab Đã xóa: Ảnh, Mã, Tên, Ngày xóa, nút Khôi phục.

**Bấm từng bước:** Xóa → hỏi lại → sản phẩm vào Đã xóa, website gỡ xuống. Khôi phục được trong 30 ngày. Đơn cũ vẫn xem được sản phẩm. Mã vẫn giữ chỗ, chưa dùng lại được.

**Khóa gì:** không có. **Khi lỗi:** quá 30 ngày → báo không khôi phục được. Đổi trạng thái nhiều sản phẩm mà có dòng lỗi → nói rõ dòng nào.

**API và cách kiểm:** `deleteProduct`, `restoreProduct`, `listDeletedProducts` đã có. Đổi trạng thái nhiều sản phẩm: gọi `updateProduct` từng cái. Kiểm: sản phẩm còn tồn, đang nằm trong đơn chưa giao, vừa bị người khác sửa.

## Việc 8 (khóa, để sau). Danh mục

**Mở từ đâu:** menu Sản phẩm → Danh mục.

**Hiện gì:** tab Danh mục sản phẩm, Danh mục nội bộ (khóa). Lọc Tên, Mã. Bảng dạng cây, tối đa 3 cấp: Tên, Mã, Trạng thái, Thứ tự (sửa tại dòng), Số SP. Popup Thêm, Sửa: Trạng thái, Tên*, Mã*, Danh mục cha, Thứ tự.

**Bấm từng bước:** Thêm mới → nhập tên, chọn danh mục cha → Lưu. Menu dòng: Sửa, Thêm danh mục con, Xóa. Đổi danh mục thì menu và trang danh mục trên website đổi theo.

**Khóa gì:** Ảnh, Icon, Hiển thị trang chủ, Mô tả, Tag, 3 ô meta, Nhập Excel, Xuất, Xoá cache, Chuyển SP sang danh mục khác, Gỡ SP, Link website.

**Khi lỗi:** danh mục còn sản phẩm đang bán hoặc còn danh mục con → không cho xóa, nói còn bao nhiêu.

**API và cách kiểm:** `listCategories`, `createCategory`, `updateCategory`, `archiveCategory`. "Xóa" ở CRM là cất đi, chưa có nút lấy lại. Thiếu: số SP mỗi danh mục. Kiểm: đủ 3 cấp, kéo thành con của chính nó, tên dài.

## Việc 9 (khóa, để sau). Thuộc tính

**Mở từ đâu:** menu Sản phẩm → Thuộc tính.

**Hiện gì:** tab Thuộc tính, Nhóm thuộc tính (khóa). Cột ID, Tên, Giá trị (số lượng), Mã, Thứ tự. Bấm một thuộc tính → popup danh sách giá trị.

**Bấm từng bước:** Thêm mới → Tên, Mã → Lưu. Mở thuộc tính → thêm giá trị.

**Khóa gì:** Sửa, Xóa (máy chủ chỉ cho thêm), Bắt buộc nhập, Tìm kiếm, Đơn vị, Mô tả, Thuộc tính cha, Nhập excel.

**Khi lỗi:** giá trị trùng → báo ngay dưới ô.

**API và cách kiểm:** `listAttributes`, `createAttribute`, `addAttributeValue`. Thiếu: sửa, xóa. Kiểm: thuộc tính 87 giá trị như Màu sắc của shop.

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

## Việc 13 (khóa, để sau). Tab Website của sản phẩm

**Mở từ đâu:** popup Thêm, Sửa → tab Website.

**Hiện gì:** Mô tả ngắn, Bài viết chi tiết (đoạn văn, tiêu đề, danh sách, ảnh), công tắc hiện trên website.

**Bấm từng bước:** sửa bài → Lưu → website đổi theo. Bật hiện lên website chỉ khi sản phẩm đủ ảnh, giá.

**Khóa gì:** Meta, Tags, UpSale, Video, Tên khác, Giá cũ, Thứ tự, SP mới, SP hot, Đặc điểm nổi bật, Khuyến mại.

**Khi lỗi:** chưa đủ điều kiện hiện web → nói thiếu gì.

**API và cách kiểm:** `updateProduct` (mô tả, bài viết), `publishProducts`, `unpublishProducts`, `getCatalogLaunchReadiness`. Kiểm: bài có 10 ảnh, sản phẩm thiếu ảnh.

## Việc 14 (khóa, để sau). Các màn máy chủ chưa có gì

Hiện đúng chỗ, có ổ khóa. Cột, bộ lọc, nút đã chép ở `docs/luong-nhanh/san-pham.md`, khi mở khóa thì làm theo đó.

| Màn, ô | Vì sao khóa |
|---|---|
| Thương hiệu, Danh mục nội bộ, Đơn vị tính, Giá sỉ, VAT, Combo, IMEI, Bảo hành | Máy chủ chưa có chỗ lưu |
| Lô sản phẩm | 0 dòng trên Nhanh, máy chủ chưa có |
| Thời gian lưu kho, Tồn kho (mỗi kho một cột) | Chưa có API; tồn từng sản phẩm đã xem được ở việc 3 |
| Lịch sử sửa xóa, Lịch sử sửa của sản phẩm | Dữ liệu đã lưu ở máy chủ, khi cần thì làm màn |
| Set lại SP hot, new, cha con; Giá theo chi nhánh; Khuyến mại từ dòng | Máy chủ chưa có |

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Trạng thái: Nhanh có Mới, Đang bán, Ngừng bán, Hết hàng; máy chủ CRM có nháp, đang bán, ngừng bán | Hiện "Mới" cho nháp (chưa bán, chưa lên website). "Hết hàng" không chọn tay, tự hiện khi có thể bán bằng 0. **Hỏi chủ shop** |
| Nhanh có cả Giá nhập và Giá vốn (tự tính); CRM chỉ có một số, gõ tay | Một số dùng chung, tên "Giá vốn". Trong form và chi tiết, ô Giá nhập và Giá vốn cùng hiện số này. **Hỏi chủ shop** |
| Nhân viên bán hàng có được thấy giá vốn không | Hiện như Nhanh đang hiện. **Hỏi chủ shop** |
| Cột "Bán" của Nhanh tính trong bao lâu | Dùng số 30 ngày, ghi rõ "Bán 30 ngày" ở chú thích cột |
| Phân trang của Nhanh đếm theo dòng con hay sản phẩm cha | Đếm theo sản phẩm cha, để một sản phẩm không bị cắt sang hai trang |
| Bộ lọc trong "Tất cả bộ lọc" của Nhanh | Chưa mở, xem khi dựng việc 1 |
