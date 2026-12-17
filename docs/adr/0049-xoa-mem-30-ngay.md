# ADR-49 — Xóa mềm 30 ngày cho mẫu, khách, nhà cung cấp (HV23)

Trạng thái: đã duyệt theo ủy quyền (Task 570, 29/11/2026; chủ shop chốt HV23 ở vòng 3 rà UI/UX, giao Claude tự chốt
chi tiết theo spec, chờ chủ shop xem lại); bổ sung spec 05 mục 0 ("Xóa mềm (`deleted_at`) cho dữ liệu danh mục; chứng từ
tiền/kho không xóa, chỉ đảo") và ADR-46 (thêm `customer.customer_deleted_identities` vào nhóm 5).
Ngày: 29/11/2026
Kiểm bằng: test ở mục "Kiểm ở đâu".

## Bối cảnh

HV23 (mockup `docs/mockups/ux-2911/bo-component.html`): xóa mẫu, khách, nhà cung cấp là ẩn và lấy lại được trong 30
ngày (thư mục "Đã xóa"), không xóa hẳn ngay. Hôm nay không có đường xóa nào cho ba thứ này: mẫu có cột `deleted_at`
(0114) mà crm_app không được ghi, mọi đường đọc của catalog và website đã lọc `deleted_at IS NULL`; khách và nhà cung cấp
chưa có cột. Đơn, phiếu kho, sổ tồn, sổ tiền tham chiếu ba bảng này bằng khóa ngoại và chỉ ghi thêm (spec 05), nên "xóa
hẳn" không thể là `DELETE` dòng.

## Quyết định

1. **Xóa là đặt `deleted_at`, `deleted_by`** trên dòng (khách: mọi hồ sơ của nhóm gộp, cùng một mốc). Không `DELETE`.
   Đường đọc để chọn cho việc mới (danh sách, tìm, ô chọn khi lên đơn, lập phiếu nhập, website, xuất tệp, ứng viên gộp)
   bỏ dòng đã xóa; đường đọc chứng từ cũ theo mã (đơn cũ, phiếu cũ, báo cáo quá khứ) vẫn thấy dòng (đơn cũ giữ tên,
   giá). Đường ghi theo mã (sửa, gộp, đổi nhãn, thêm SĐT…) coi dòng đã xóa là không có (`ErrNotFound`).
2. **"Đã xóa"** là danh sách riêng: dòng có `deleted_at` trong 30 ngày gần nhất và chưa dọn (`purged_at IS NULL`).
   **Khôi phục** được khi còn trong 30 ngày; quá hạn → `restore_expired` (410). Xóa và khôi phục có khóa chống trùng,
   `version` (409 khi lệch), audit, sự kiện như một lần sửa (mẫu: `product.updated`, để website gỡ hay hiện lại mẫu).
3. **Mã duy nhất khi đang ở "Đã xóa":**
   - Mẫu: mã mẫu, SKU, barcode **vẫn giữ chỗ** (unique cũ không đổi). Barcode đã in trên tem; cho mã khác dùng lại sẽ
     làm tem cũ quét ra mẫu khác. Tạo mẫu mới trùng mã của mẫu đã xóa → `product_code_deleted` (409) để màn hình bảo
     "khôi phục hoặc đổi mã". Khôi phục mẫu vì thế không bao giờ trùng mã.
   - Nhà cung cấp: tên duy nhất **chỉ giữa các nhà cung cấp chưa xóa** (unique từng phần). Khôi phục mà tên đã có người
     dùng → `supplier_name_taken` (409), không đổi gì.
   - Khách: SĐT, PSID… (`customer_identities`) **được nhả ra ngay khi xóa**: dời sang bảng
     `customer.customer_deleted_identities` (chỉ crm_app chèn, xóa; RLS). Nhờ vậy đơn hay tin nhắn mới của cùng SĐT
     tạo khách mới, không dính vào hồ sơ đang ẩn. Khôi phục đưa danh tính về lại; có danh tính đã thuộc khách khác →
     `identity_taken` (409, kèm `ownerId` của khách đang giữ; mã có sẵn), không đổi gì (nhân viên gộp hai hồ sơ sau khi khôi phục bằng cách xóa hồ sơ mới
     hoặc gộp tay).
4. **Chặn xóa** chỉ khi việc đang dở sẽ mất dấu: nhà cung cấp đang có phiếu nhập nháp → `supplier_in_use` (409).
   Mẫu còn tồn: không chặn — kho vẫn nhập, xuất, kiểm được biến thể của mẫu đã xóa (hàng thật còn trên kệ), báo cáo
   tồn vẫn thấy; mẫu không bán được nữa (`variants_v.sellable` đã gồm `deleted_at IS NULL`, KH12). Khách: không chặn
   (đơn giữ bản chụp tên, địa chỉ); đơn đang giao vẫn cập nhật chỉ số của hồ sơ đã xóa. Xóa khách theo nhóm gộp (id là
   gốc hay hồ sơ con đều xóa cả nhóm). Hồ sơ sinh nhật của nhóm dừng nhận quà cùng mốc xóa; khôi phục bật lại đúng
   những hồ sơ đã dừng vì lần xóa đó.
5. **Quá 30 ngày không dọn** (Task 713, chủ shop chốt 17/12/2026 "Chọn B", thay mục 5, 6 cũ của Task 570, 607):
   quá hạn chỉ hết đường khôi phục và không còn trong "Đã xóa" (tính theo `deleted_at`); dòng giữ nguyên, không xóa
   hay ẩn danh dữ liệu nào (tên, SĐT, địa chỉ, ghi chú, chat, đơn, vận đơn, tệp). Mã của mẫu đã xóa **không dùng lại**
   (cùng lý do barcode ở mục 3). Cột `purged_at`, bảng `<schema>.erased_customers`, cờ `app.erasure` của trigger còn
   trong database (không migration thu hẹp) nhưng không mã nào ghi nữa.
6. **Khách yêu cầu xóa dữ liệu cá nhân** (Nghị định 13/2023): không có đường tự động; xóa tay khi có yêu cầu. Chủ shop
   đã biết và chọn (17/12/2026).

## Phương án đã bỏ

- `DELETE` thật sau 30 ngày: vướng khóa ngoại của đơn, sổ tồn, sổ tiền (chỉ ghi thêm).
- Unique từng phần cho mã mẫu, SKU, barcode: SKU, barcode nằm ở bảng biến thể, không có `deleted_at` của mẫu; và tem
  đã in.
- Giữ danh tính khách tại chỗ, lọc khi tra: mọi đường tra SĐT, PSID (lên đơn, hộp chat, website, gộp) phải sửa và vẫn
  vướng unique cũ, đơn mới của cùng SĐT không tạo được khách mới.
- Tự khôi phục khách khi SĐT quay lại: trái ý người đã xóa (hay xóa hồ sơ rác, hồ sơ thử).

## Kiểm ở đâu

Xem tệp task `docs/tasks/task-570.md`, bảng bằng chứng (test của gói catalog, customer, inventory và httpapi: tenant
khác không thấy, xóa rồi khôi phục, quá hạn, trùng mã/tên/SĐT khi khôi phục); Task 713: `tests/e2e` `TestWorkerRoleRunsSchedules` (lịch dọn không đổi dữ liệu quá hạn).
