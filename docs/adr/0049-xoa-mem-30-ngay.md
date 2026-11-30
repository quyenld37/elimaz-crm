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
5. **Dọn sau 30 ngày** bằng hàm dọn theo tenant của lịch `platform.cleanup_tenant` (mỗi 5 phút, tối đa 500 dòng mỗi
   loại mỗi lần, `FOR UPDATE SKIP LOCKED`; khách: khóa cả nhóm SKIP LOCKED, nhóm thiếu dòng để kỳ sau): đặt `purged_at` (hết đường khôi phục, không còn trong "Đã xóa"); với khách
   thì xóa hẳn danh tính đã cất, xóa sạch địa chỉ (tên người nhận, SĐT, số nhà về rỗng), tên khách thành "Khách đã xóa",
   bỏ ngày sinh; với nhà cung cấp thì SĐT, ghi chú về rỗng. Dòng vẫn còn cho chứng từ cũ. Mã của mẫu đã dọn **không
   dùng lại** (cùng lý do barcode ở mục 3).

6. **Dọn dữ liệu cá nhân ở module khác** (Task 607; spec 04 dòng Audit log, 09 H11): khách đã dọn (`purged_at`, cột
   nối cuối `customers_v` ở 0745) là "khách đã yêu cầu xóa" (QĐ-607-1). `customer.PurgeDeleted` còn xóa nội dung ghi
   chú khách, góp ý gắn hồ sơ và ghi audit `customer.purge`. Sau nó, trong cùng transaction của lịch
   `platform.cleanup_tenant`, mỗi module có một hàm dọn (`conversation`, `order`, `fulfillment` `.EraseCustomers`)
   chọn khách có `purged_at` chưa có dấu `<schema>.erased_customers` của mình, khóa dòng của khách bằng `SKIP LOCKED`
   (thiếu dòng → kỳ sau), xóa dữ liệu cá nhân, ghi dấu và audit `customer.erase` (vùng, số dòng):
   - chat: xóa hẳn tin, lịch sử sửa, ghi nhận chốt live, tệp đính kèm, ảnh đại diện (như hạn giữ 24 tháng); hội thoại
     còn hẹn gọi lại hay nhật ký gọi giữ vỏ rỗng; ghi chú hẹn gọi lại, ghi chú cuộc gọi về rỗng;
   - đơn: giữ tiền, trạng thái, dòng hàng, tỉnh/xã; xóa tên, SĐT, số nhà, ghi chú cho hãng, ghi chú đơn, ghi chú/tin/ảnh
     yêu cầu; vận đơn: xóa tên, SĐT, số nhà (`ship_to`, yêu cầu đổi địa chỉ), payload thô của hãng, ghi chú gọi lại,
     nhãn đã in. Khách còn đơn đang mở thì đơn và vận đơn chờ tới khi đơn kết thúc.
   Bảng chỉ ghi thêm có nội dung của khách cho `UPDATE` đúng cột dữ liệu cá nhân khi transaction bật cờ `app.erasure`
   (`datadeletion.WithErasure`). Tệp xuất không cần dọn: hạn giữ ≤ 7 ngày, kho tự xóa.

## Phương án đã bỏ

- `DELETE` thật sau 30 ngày: vướng khóa ngoại của đơn, sổ tồn, sổ tiền (chỉ ghi thêm).
- Unique từng phần cho mã mẫu, SKU, barcode: SKU, barcode nằm ở bảng biến thể, không có `deleted_at` của mẫu; và tem
  đã in.
- Giữ danh tính khách tại chỗ, lọc khi tra: mọi đường tra SĐT, PSID (lên đơn, hộp chat, website, gộp) phải sửa và vẫn
  vướng unique cũ, đơn mới của cùng SĐT không tạo được khách mới.
- Tự khôi phục khách khi SĐT quay lại: trái ý người đã xóa (hay xóa hồ sơ rác, hồ sơ thử).

## Kiểm ở đâu

Xem tệp task `docs/tasks/task-570.md`, bảng bằng chứng (test của gói catalog, customer, inventory và httpapi: tenant
khác không thấy, xóa rồi khôi phục, quá hạn, trùng mã/tên/SĐT khi khôi phục, dọn sau 30 ngày).
