# Bảng khớp: 438 dòng quyền của Nhanh với quyền của CRM

Lập 24/12/2026, đi cùng `phan-quyen.md` (việc 3, 7). Dòng lấy từ `docs/luong-nhanh/phan-quyen.md` mục 7, đúng tên, đúng thứ tự. Đối với `docs/quyen.md`, quyền của từng API trong `openapi/openapi.yaml`, và phần làm hay khóa ở plan từng module. Ô tích mặc định của 14 nhóm nằm ở mục 7 đó, không chép lại.

| Loại | Nghĩa là | Ô trên màn | Số dòng |
|---|---|---|---|
| Có sẵn quyền | CRM đã có một quyền riêng cho dòng này | Tích được | 24 |
| Tách quyền | CRM làm được việc này nhưng quyền đang gộp với việc khác; thêm quyền mới, quyền cũ giữ tên | Tích được khi tách xong | 40 |
| Chờ máy chủ | Plan đã chốt làm, máy chủ chưa có | Tích được khi máy chủ xong | 15 |
| Khóa | CRM chưa có, hoặc plan đang khóa màn đó | Ổ khóa. Cột Quyền có ghi tên thì khi mở màn là dùng được | 359 |
| **Tổng** | | | **438** |

Nhiều dòng chung một quyền thì tích dòng này sẽ đổi luôn dòng kia, nên dòng "Tách quyền" không được cho tích trước khi tách.

## Sản phẩm

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Quản lý sản phẩm** | | | |
| Danh sách sản phẩm | Tách quyền | `catalog.read` |  |
| Xuất dữ liệu danh sách sản phẩm | Khóa | `report.export` | Nút Xuất dữ liệu đang khóa |
| Thêm sản phẩm | Tách quyền | `catalog.manage` |  |
| Sửa sản phẩm | Tách quyền | `catalog.manage` | Kèm catalog.launch.publish (hiện, ẩn trên website) |
| Xóa sản phẩm | Tách quyền | `catalog.manage` |  |
| Xóa ảnh sản phẩm | Tách quyền | `catalog.manage` |  |
| Upload ảnh sản phẩm | Tách quyền | `catalog.manage`, `files.upload` |  |
| Đổi trạng thái sản phẩm | Tách quyền | `catalog.manage` | Đổi từng sản phẩm; đổi nhiều sản phẩm một lượt đang khóa |
| Sửa thông tin trên website | Khóa |  | Tab Website đang khóa |
| Sản phẩm tồn kho | Tách quyền | `inventory.read` | Tab Tồn kho trong chi tiết sản phẩm |
| Thời gian lưu kho | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`san-pham.md`) |
| Xem giá nhập sản phẩm | Tách quyền | `catalog.read` | Thiếu quyền thì máy chủ không trả giá nhập, giá vốn |
| Xem giá sỉ | Có sẵn quyền | `catalog.wholesale.read` | Xem, gõ giá sỉ của sản phẩm (san-pham.md việc 15) |
| Chia sản phẩm theo thuộc tính | Khóa |  | Nút "Chia thuộc tính" ở màn Sản phẩm của Nhanh; CRM chưa làm |
| Chi tiết sản phẩm | Tách quyền | `catalog.read` |  |
| Sản phẩm chi nhánh | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`san-pham.md`) |
| Log sửa xóa sản phẩm | Có sẵn quyền | `catalog.log.read` | Tab Lịch sử sửa của sản phẩm; như Nhanh, chưa nhóm nào tích sẵn |
| Gắn nhãn sản phẩm | Khóa | `catalog.manage` | Gắn nhãn đang khóa |
| **In mã vạch sản phẩm** | | | |
| In mã vạch sản phẩm | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`san-pham.md`) |
| **Thuộc tính sản phẩm** | | | |
| Danh sách thuộc tính | Tách quyền | `catalog.manage` |  |
| Giá trị thuộc tính | Tách quyền | `catalog.manage` |  |
| Nhóm thuộc tính | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`san-pham.md`) |
| **Lô sản phẩm** | | | |
| Danh sách Lô sản phẩm | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`san-pham.md`) |
| Thêm Lô sản phẩm | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`san-pham.md`) |
| Sửa Lô sản phẩm | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`san-pham.md`) |
| Xóa Lô sản phẩm | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`san-pham.md`) |
| **Thương hiệu sản phẩm** | | | |
| Quản lý thương hiệu sản phẩm | Có sẵn quyền | `catalog.brand.manage` | Màn Thương hiệu (san-pham.md việc 15) |

## Kho hàng

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Phiếu XNK** | | | |
| Danh sách phiếu XNK | Tách quyền | `inventory.read` |  |
| Xuất excel danh sách phiếu XNK | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Chi tiết hóa đơn xuất nhập kho | Tách quyền | `inventory.read` | Mở chi tiết một phiếu |
| Chi tiết phiếu XNK | Khóa |  | Nhanh dùng khi in phiếu kho; In phiếu đang khóa, kho-hang.md việc 10 |
| Sửa hóa đơn XNK | Chờ máy chủ |  | Sửa phiếu không phải của nhà cung cấp, kho-hang.md việc 7 |
| Sửa ghi chú hóa đơn / phiếu XNK | Chờ máy chủ |  | Nằm trong Sửa phiếu, kho-hang.md việc 7 |
| Thêm phiếu trả nhà cung cấp | Tách quyền | `inventory.documents.create`, `inventory.documents.post` | Phiếu xuất; cần cả hai quyền (soạn, ghi sổ) |
| Gắn nhãn cho hóa đơn XNK | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Thêm phiếu nhập nhà cung cấp | Tách quyền | `inventory.documents.create`, `inventory.documents.post` | Phiếu nhập; cần cả hai quyền (soạn, ghi sổ) |
| Xóa phiếu XNK | Chờ máy chủ |  | Xóa phiếu lập tay, kho-hang.md việc 7 |
| In các phiếu xnk đã chọn | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Sửa VAT XNK | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Hiển thị số điện thoại khách hàng trang danh sách phiếu XNK | Khóa |  | Đã thử 24/12: thiếu dòng này thì cột Khách hàng che SĐT. Danh sách phiếu của CRM chỉ hiện tên khách, không có SĐT để che |
| **Sản phẩm XNK** | | | |
| Sửa nhập/xuất kho | Chờ máy chủ |  | Sửa phiếu nhập, trả nhà cung cấp, kho-hang.md việc 7 |
| Danh sách sản phẩm XNK | Chờ máy chủ |  | kho-hang.md việc 9 |
| Sửa sản phẩm XNK | Chờ máy chủ |  | Nằm trong Sửa phiếu, kho-hang.md việc 7 |
| Xóa sản phẩm XNK | Chờ máy chủ |  | Nằm trong Sửa phiếu, kho-hang.md việc 7 |
| Xuất Excel danh sách sản phẩm XNK | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| **Sản phẩm tồn kho** | | | |
| Danh sách hàng lỗi | Khóa | `inventory.read` | Màn Hàng lỗi đang khóa |
| Nhập tồn kho bị lỗi | Khóa | `inventory.documents.create`, `inventory.documents.post` | Màn Hàng lỗi đang khóa |
| Xóa tồn kho bị lỗi | Khóa | `inventory.documents.create`, `inventory.documents.post` | Màn Hàng lỗi đang khóa |
| Xem tồn kho dn bán khi bán giữa 2 doanh nghiệp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Danh sách yêu cầu xuất bán giữa 2 doanh nghiệp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Chi tiết yêu cầu xuất bán giữa 2 doanh nghiệp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| **Yêu cầu XNK** | | | |
| Phiếu yêu cầu XNK | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Chi tiết phiếu yêu cầu XNK | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Sửa phiếu yêu cầu XNK | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Sản phẩm yêu cầu XNK | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Xóa sản phẩm yêu cầu XNK | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Thêm yêu cầu XNK từ nhà cung cấp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Thêm yêu cầu XNK bán sỉ | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Thêm phiếu yêu cầu XNK bán lẻ | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Thêm phiếu yêu cầu XNK khác | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Duyệt XNK bán sỉ nháp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Duyệt XNK bán lẻ nháp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Duyệt phiếu yêu cầu XNK khác | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Thêm phiếu yêu cầu xuất bán giữa 2 doanh nghiệp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Duyệt phiếu yêu cầu xuất bán giữa 2 doanh nghiệp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Xác nhận yêu cầu bán lẻ | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Xác nhận yêu cầu bán sỉ | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Duyệt phiếu yêu cầu XNK | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Hủy phiếu XNK nháp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Xóa phiếu XNK nháp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Cập nhật ghi chú phiếu XNK nháp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Gộp phiếu XNK nháp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| **Chuyển kho** | | | |
| Phiếu xuất nhập chuyển kho | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Xuất excel phiếu xuất nhập chuyển kho | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Thêm phiếu chuyển kho | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Phiếu chuyển kho nháp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Thêm phiếu chuyển kho nháp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Chi tiết phiếu chuyển kho nháp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Sửa phiếu chuyển kho nháp | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Duyệt phiếu chuyển kho | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Xác nhận phiếu chuyển kho | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Phân phối theo tỷ lệ | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| **Quản lý kiểm kho** | | | |
| Danh sách phiếu kiểm kho | Tách quyền | `inventory.read` |  |
| Tạo phiếu bù trừ kiểm kho | Có sẵn quyền | `inventory.stocktake.apply` |  |
| Thêm phiếu kiểm kho | Có sẵn quyền | `inventory.stocktake` |  |
| Báo cáo kiểm kho | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Tìm sản phẩm thiếu | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Xóa phiếu kiểm kho | Khóa | `inventory.stocktake` | Xóa đang khóa; Hủy phiếu đang mở đi cùng quyền kiểm kho |
| Gộp phiếu kiểm kho | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Danh sách sản phẩm kiểm kho | Khóa | `inventory.read` | Tab Sản phẩm kiểm kho đang khóa |
| Tính toán lại tồn sản phẩm | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Thêm phiếu kiểm kho nhiều kho | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| **Hạn mức tồn kho** | | | |
| Hạn mức tồn kho | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| **Dự báo nhập hàng** | | | |
| Dự báo nhập hàng | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| **Vị trí sản phẩm trong kho** | | | |
| Vị trí sản phẩm | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Lịch sửa xếp / lấy sản phẩm | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Danh mục vị trí | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| Phiếu xuất nhập vị trí | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |
| **Log sửa xóa XNK** | | | |
| Lịch sử sửa xóa XNK | Khóa | `audit.read` | Mở khi Sửa, Xóa phiếu làm xong |
| lịch sử xóa sản phẩm | Khóa |  | Màn đang khóa hoặc máy chủ chưa có (`kho-hang.md`) |

## Bán hàng

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Hóa đơn bán hàng** | | | |
| Thêm hóa đơn bán lẻ | Có sẵn quyền | `pos.sell` | Bán tại quầy (`kenh-ban.md`): một khóa cho lập và xem hóa đơn |
| Thêm hóa đơn bán sỉ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Danh sách hóa đơn bán lẻ | Khóa |  | Đi theo dòng Thêm hóa đơn bán lẻ (`pos.sell`) |
| Gắn nhãn cho hóa đơn bán hàng | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Danh sách hóa đơn bán sỉ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Cho tự sửa chiết khấu bán lẻ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Cho tự sửa chiết khấu bán sỉ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Sửa hóa đơn bán lẻ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Sửa hóa đơn bán sỉ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Chi tiết hóa đơn | Khóa |  | Đi theo dòng Thêm hóa đơn bán lẻ (`pos.sell`) |
| Hóa đơn trả hàng | Khóa |  | Trang cũ của Nhanh, mở ra báo 404. Trang đang dùng là "Danh sách hóa đơn trả hàng" |
| Xuất excel danh sách hóa đơn bán lẻ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Xuất excel danh sách hóa đơn bán sỉ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Bán hàng giữa 2 doanh nghiệp | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Trả hàng giữa 2 doanh nghiệp | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Xóa hóa đơn bán hàng | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Tạo gói sản phẩm | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Bung gói sản phẩm | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Cho phép tặng quà khi lập hóa đơn bán hàng | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Cho phép bỏ chiết khấu tự động khi lập hóa đơn bán hàng | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| In hóa đơn bán hàng | Khóa |  | Đi theo dòng Thêm hóa đơn bán lẻ (`pos.sell`) |
| Tạo đơn hàng chuyển hàng giữa hai kho | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Cho phép sửa số lượng quà tặng | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Cho phép bỏ tích điểm tự động khi lập hóa đơn bán hàng | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Cho phép sửa giá sản phẩm khi tạo hóa đơn bán lẻ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Cho phép sửa giá sản phẩm khi tạo hóa đơn bán sỉ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Cho phép sửa giá sản phẩm dịch vụ khi tạo hóa đơn bán lẻ, bán sỉ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Sửa VAT hóa đơn bán lẻ, bán sỉ, đơn hàng | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| **Quản lý nợ quà tặng** | | | |
| Danh sách quà đang được xử lý | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Xóa nợ quà | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Trả nợ quà tặng | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Hoàn trả quà tặng | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| **Hóa đơn nháp** | | | |
| Danh sách hóa đơn nháp | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Thêm hóa đơn nháp | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Chi tiết hóa đơn nháp | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Xóa hóa đơn nháp | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| **Trả hàng** | | | |
| Danh sách hóa đơn trả hàng | Tách quyền | `order.read` | Danh sách Trả hàng |
| Trả hàng từ hóa đơn bán lẻ | Có sẵn quyền | `pos.return` | Bán tại quầy (`kenh-ban.md`, PR Q-4): một khóa cho lập và xem phiếu trả |
| Sửa hóa đơn trả hàng | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Sửa hóa đơn trả hàng không cần hóa đơn | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Trả hàng từ đơn hàng online | Có sẵn quyền | `order.return` | Tạo phiếu trả hàng |
| Thêm trả hàng không cần hóa đơn | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| **/pos/permission** | | | |
| Hiển thị số điện thoại khách hàng hóa đơn bán lẻ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |
| Hiển thị số điện thoại khách hàng hóa đơn bán sỉ | Khóa |  | CRM chưa có bán tại quầy, bán sỉ |

## Đơn hàng

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Quản lý đơn hàng** | | | |
| Danh sách đơn đặt hàng | Tách quyền | `order.read` | Gồm mở chi tiết đơn; kèm fulfillment.read để xem vận đơn trong đơn, order.requests.read để xem yêu cầu của khách |
| Thêm đơn hàng | Tách quyền | `order.create` |  |
| Lưu đơn nháp | Khóa |  | CRM không có trạng thái Nháp (chủ shop 24/12) |
| Cho phép sửa giá sản phẩm khi tạo đơn hàng | Chờ máy chủ |  | don-hang.md việc 9 |
| Cho phép sửa giá sản phẩm dịch vụ khi tạo đơn hàng | Khóa |  | CRM không có sản phẩm dịch vụ |
| Sửa đơn hàng | Tách quyền | `order.update` | Kèm xử lý yêu cầu về đơn, gọi lại khách, ghi tiền cọc và chuyển khoản |
| Sửa ghi chú đơn hàng | Tách quyền | `order.update` |  |
| Xác nhận đơn hàng | Tách quyền | `order.confirm` | Đang chung với đặt lý do chờ |
| Xác nhận nhặt hàng và Đóng gói | Có sẵn quyền | `fulfillment.pack` |  |
| Xóa đơn đặt hàng | Chờ máy chủ |  | don-hang.md việc 7e, 9 |
| Gửi đơn hàng sang hãng vận chuyển | Có sẵn quyền | `fulfillment.ship` | Kèm fulfillment.quote để xem phí |
| Copy đơn hàng | Tách quyền | `order.create` |  |
| Gộp đơn hàng | Khóa |  | Đang khóa ở `don-hang.md` |
| Danh sách đơn hàng đã bị xóa | Chờ máy chủ |  | Tab Lịch sử sửa xóa, don-hang.md việc 7e |
| Kiểm tra đơn trùng | Khóa |  | Màn Đơn trùng đã bỏ (02/01/2027); popup Nghi trùng đi kèm Hủy đơn |
| Đổi trạng thái và ngày giao hàng | Tách quyền | `order.confirm`, `order.cancel` | Chờ xác nhận, Hủy đơn, kèm "Không trùng" ở popup Nghi trùng (`order.duplicates.resolve`); ngày giao hàng CRM chưa có |
| Đổi đơn Thành công sang trạng thái khác | Khóa | `fulfillment.correct` | Không có trong menu trạng thái của plan Đơn hàng |
| Đổi đơn sang trạng thái Thành công | Khóa | `fulfillment.manual_status` | Chỉ dùng cho đơn tự giao, chưa có trên màn |
| Chuyển đơn sang kho khác | Khóa |  | Đang khóa ở `don-hang.md` |
| Hủy đơn hàng đã gửi HVC | Có sẵn quyền | `fulfillment.cancel` |  |
| Danh sách đơn hàng đã thanh toán (Doanh nghiệp) | Khóa |  | Đang khóa ở `don-hang.md` |
| Import đơn hàng | Khóa |  | Đang khóa ở `don-hang.md` |
| Thông tin chi tiết đơn hàng | Khóa |  | Trên Nhanh thiếu ô này vẫn mở được chi tiết. CRM: xem được danh sách đơn thì mở được chi tiết |
| Danh sách khiếu nại đơn hàng | Khóa |  | Đang khóa ở `don-hang.md` |
| Thêm khiếu nại đơn hàng | Khóa |  | Đang khóa ở `don-hang.md` |
| Import trạng thái đơn hàng | Khóa |  | Đang khóa ở `don-hang.md` |
| In nhãn đơn hàng | Có sẵn quyền | `fulfillment.print` | Trên Nhanh, thiếu ô này thì cả 4 kiểu in đều mất |
| Xuất excel danh sách đơn hàng | Khóa |  | Nút Xuất dữ liệu đang khóa |
| Đối soát đơn tự vận chuyển | Có sẵn quyền | `cash.statements.import` (kèm `cash.statements.confirm`, `files.upload`) | Mở ở DS-3 (30/12/2026): Đối soát COD, nhập và chốt bảng kê. Tích sẵn cho Kế toán, không theo ô tích của Nhanh; điều chỉnh sổ (`cash.adjust`) vẫn chỉ chủ shop |
| Cho tự sửa chiết khấu đơn hàng | Tách quyền | `order.create`, `order.update` |  |
| Đóng gói đơn hàng | Khóa | `fulfillment.pack` | Màn Đóng gói quét mã đã bỏ (02/01/2027) |
| Sửa thanh toán đơn sau khi đã gửi HVC kết nối riêng | Khóa |  | Đang khóa ở `don-hang.md` |
| Đơn chờ gửi lại sang hãng vận chuyển | Khóa |  | Đang khóa ở `don-hang.md` |
| Cập nhật người đóng gói | Khóa |  | Đang khóa ở `don-hang.md` |
| Gắn nhãn đơn hàng | Khóa |  | Đang khóa ở `don-hang.md` |
| Quản lý giao hàng 1 phần | Khóa | `fulfillment.correct` | Tab GH1P đã bỏ (02/01/2027) |
| **/order/payment** | | | |
| Danh sách các lần đã thanh toán (Doanh nghiệp) | Khóa |  | Đang khóa ở `don-hang.md` |
| Danh sách nợ cước | Khóa |  | Đang khóa ở `don-hang.md` |
| **Khiếu nại đơn hàng** | | | |
| Import khiếu nại | Khóa |  | Đang khóa ở `don-hang.md` |
| **/order/depot** | | | |
| Nhập kho đơn hàng | Có sẵn quyền | `order.return.receive` | Nhận hàng hoàn. Nhanh không tích sẵn cho nhóm nào |
| Xuất kho đơn hàng | Khóa |  | Nút "Tạo phiếu xuất kho" chỉ hiện khi bật cài đặt "Tạo phiếu xuất kho thủ công cho đơn hàng"; shop đang tắt |
| **/order/permission** | | | |
| Hiển thị số điện thoại khách hàng | Chờ máy chủ |  | Che ở máy chủ, việc 7 mục 5 |

## Vận chuyển

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Quản lý biên bản bàn giao** | | | |
| Danh sách biên bản bàn giao | Khóa |  | Biên bản bàn giao, Tour: chưa có |
| In biên bản bàn giao | Khóa |  | Biên bản bàn giao, Tour: chưa có |
| Thêm biên bản bàn giao | Khóa |  | Biên bản bàn giao, Tour: chưa có |
| Xóa biên bản bàn giao | Khóa |  | Biên bản bàn giao, Tour: chưa có |
| Gửi hãng vận chuyển | Khóa |  | Biên bản bàn giao, Tour: chưa có |
| Sửa biên bản bàn giao vận đơn | Khóa |  | Biên bản bàn giao, Tour: chưa có |
| Đổi trạng thái đơn trong biên bản | Khóa |  | Biên bản bàn giao, Tour: chưa có |
| Sửa ghi chú biên bản bàn giao | Khóa |  | Biên bản bàn giao, Tour: chưa có |
| Gộp biên bản bàn giao | Khóa |  | Biên bản bàn giao, Tour: chưa có |
| **Quản lý Tour** | | | |
| Xóa đơn hàng khỏi Tour | Khóa |  | Biên bản bàn giao, Tour: chưa có |

## Khách hàng

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Thẻ khách hàng thân thiết** | | | |
| Suggest | Khóa |  | Không thấy trong giao diện Nhanh. CRM: tìm, gợi ý khách đi theo quyền xem khách |
| Xóa khách hàng | Tách quyền | `customer.write` |  |
| Đổi mã thẻ khách hàng | Khóa |  | Đang khóa ở `khach-hang.md` |
| Addcode | Khóa |  | Thêm mã thẻ khách hàng; CRM không có thẻ khách |
| Sửa thông tin khách hàng | Tách quyền | `customer.write` |  |
| Danh sách khách hàng | Tách quyền | `customer.read` |  |
| Xuất excel danh sách khách hàng | Khóa | `customer.export` | Nút Xuất dữ liệu đang khóa |
| Thêm khách hàng vào mã thẻ khách hàng | Khóa |  | Đang khóa ở `khach-hang.md` |
| Thêm khách hàng | Tách quyền | `customer.write` |  |
| Danh sách mã thẻ khách hàng | Khóa |  | Đang khóa ở `khach-hang.md` |
| Gắn nhãn cho khách hàng | Khóa | `customer.write` | Nhãn khách đang khóa |
| Xem toàn bộ khách hàng | Chờ máy chủ |  | Miễn công tắc "chỉ thấy khách gắn cho mình", việc 7 mục 4 |
| Xóa mã khách hàng | Khóa |  | Đang khóa ở `khach-hang.md` |
| Xóa mã thẻ khách hàng trang chi tiết khách hàng | Khóa |  | Đang khóa ở `khach-hang.md` |
| Chi tiết khách hàng | Tách quyền | `customer.read` |  |
| **Quản lý đợt phát hành thẻ khách hàng** | | | |
| Danh sách đợt phát hành thẻ khách hàng | Khóa |  | Đang khóa ở `khach-hang.md` |
| Xóa phát hành thẻ | Khóa |  | Đang khóa ở `khach-hang.md` |
| **Chăm sóc khách hàng** | | | |
| Danh sách phiếu CSKH | Khóa |  | Đang khóa ở `khach-hang.md` |
| Xóa phiếu | Khóa |  | Đang khóa ở `khach-hang.md` |
| Thêm CS tặng/trừ điểm, tiền tích lũy | Khóa |  | Đang khóa ở `khach-hang.md` |
| Thêm CS: gọi điện, nhắn tin, gửi email, nhận cuộc gọi | Khóa |  | Đang khóa ở `khach-hang.md` |
| Import chăm sóc khách hàng | Khóa |  | Đang khóa ở `khach-hang.md` |
| Export chăm sóc khách hàng | Khóa |  | Đang khóa ở `khach-hang.md` |
| **Quản lý khách hàng** | | | |
| Thêm cấp độ | Khóa |  | Đang khóa ở `khach-hang.md` |
| Danh sách cấp độ | Khóa |  | Đang khóa ở `khach-hang.md` |
| Sửa cấp độ | Khóa |  | Đang khóa ở `khach-hang.md` |
| Xóa cấp độ khách hàng | Khóa |  | Đang khóa ở `khach-hang.md` |
| **Quản lý nhóm khách hàng** | | | |
| Danh sách nhóm khách hàng | Khóa |  | Đang khóa ở `khach-hang.md` |
| Xóa nhóm khách hàng | Khóa |  | Đang khóa ở `khach-hang.md` |
| **Lý do CSKH** | | | |
| Danh sách lý do | Khóa |  | Đang khóa ở `khach-hang.md` |
| Thêm lý do | Khóa |  | Đang khóa ở `khach-hang.md` |
| Sửa lý do | Khóa |  | Đang khóa ở `khach-hang.md` |
| **Kiểu CSKH** | | | |
| Danh sách kiểu CSKH | Khóa |  | Đang khóa ở `khach-hang.md` |
| Thêm kiểu CS | Khóa |  | Đang khóa ở `khach-hang.md` |
| Sửa kiểu CSKH | Khóa |  | Đang khóa ở `khach-hang.md` |
| Xóa kiểu CSKH | Khóa |  | Đang khóa ở `khach-hang.md` |

## Website

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Nội dung website (Admin)** | | | |
| Nội dung website [Phân được cho DN] | Khóa |  | Module Website đang khóa |
| Cấu hình tên miền | Khóa |  | Module Website đang khóa |
| Quản lý Tag | Khóa |  | Module Website đang khóa |
| **/website/menu** | | | |
| Danh sách menu | Khóa |  | Module Website đang khóa |
| **Quản lý tin tức** | | | |
| Danh sách tin tức | Khóa |  | Module Website đang khóa |
| Danh mục tin tức | Khóa |  | Module Website đang khóa |
| Xóa tin tức | Khóa |  | Module Website đang khóa |
| **Quản lý banner** | | | |
| Quản lý banner | Có sẵn quyền | `content.manage` (kèm `content.read`, `files.upload`) | Mở ở WS-1, gồm cả Bộ phối |
| **Quản lý album ảnh** | | | |
| Danh sách danh mục album | Khóa |  | Module Website đang khóa |
| Crop ảnh chi tiết album | Khóa |  | Module Website đang khóa |
| Quản lý album ảnh | Khóa |  | Module Website đang khóa |
| **/website/contact** | | | |
| Danh sách liên hệ từ khách hàng | Khóa | `customer.feedback.read` | Module Website đang khóa |
| Xóa liên hệ | Khóa |  | Module Website đang khóa |
| **Quản lý newsletter** | | | |
| Quản lý Newsletter | Khóa |  | Module Website đang khóa |
| Quản lý Newsletter subscribers | Khóa |  | Module Website đang khóa |
| /website/newsletter/send | Khóa |  | Module Website đang khóa |
| **Quản lý subscriber** | | | |
| Quản lý Newsletter Subscriber | Khóa |  | Module Website đang khóa |
| /website/subscriber/sendtomailchimp | Khóa |  | Module Website đang khóa |
| **Javascript / CSS** | | | |
| Mã nhúng Javascript / CSS | Khóa |  | Module Website đang khóa |
| **user** | | | |
| Danh sách user đăng nhập | Khóa |  | Module Website đang khóa |

## Khuyến mại

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Cài đặt khuyến mại** | | | |
| Cài đặt chiết khấu | Khóa |  | Chỉ làm coupon (`khuyen-mai.md`) |
| Cài đặt tích điểm | Có sẵn quyền | `promotion.loyalty.manage` | Module Tích điểm (`tich-diem.md`); đọc cài đặt chỉ cần đăng nhập |
| Cài đặt Coupon (Mã giảm giá) | Có sẵn quyền | `promotion.manage` | Kèm promotion.read để xem, flash sale, quà sinh nhật |
| Cài đặt quà tặng | Khóa |  | Chỉ làm coupon (`khuyen-mai.md`) |
| Cài đặt hoa hồng bán hàng | Khóa |  | Chỉ làm coupon (`khuyen-mai.md`) |
| Cài đặt khuyến mại theo bảng giá | Khóa |  | Chỉ làm coupon (`khuyen-mai.md`) |
| **Quản lý quy định khuyến mại** | | | |
| Đổi trạng thái quy định khuyến mại | Khóa |  | Quy định của chiết khấu, không áp cho coupon. Ngừng coupon đi theo dòng Cài đặt Coupon |
| Import sản phẩm khuyến mại | Khóa |  | Chỉ làm coupon (`khuyen-mai.md`) |
| Xóa sản phẩm khuyến mại | Khóa |  | Chỉ làm coupon (`khuyen-mai.md`) |
| Thêm sản phẩm khuyến mại | Khóa |  | Chỉ làm coupon (`khuyen-mai.md`) |
| Xóa quy định khuyến mại | Khóa |  | Quy định của chiết khấu, không áp cho coupon. Xóa coupon đi theo dòng Cài đặt Coupon |
| **/promotion/engine** | | | |
| Đổi điểm lấy quà | Khóa |  | Chỉ làm coupon (`khuyen-mai.md`) |

## Nhà cung cấp

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Quản lý nhà cung cấp** | | | |
| Thay đổi trạng thái nhà cung cấp | Khóa | `inventory.suppliers.manage` | Nhà cung cấp đang khóa |
| Danh sách nhà cung cấp | Khóa | `inventory.read` | Nhà cung cấp đang khóa |
| **Sản phẩm từ nhà cung cấp** | | | |
| Danh sách sản phẩm từ nhà cung cấp | Khóa |  | Nhà cung cấp đang khóa |

## Báo cáo

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Báo cáo doanh thu** | | | |
| Theo nhân viên | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Tổng quan | Khóa |  | Trang cũ của Nhanh, mở ra báo 404; đã tích thử, màn Tổng quan không đổi |
| Doanh thu theo nhà cung cấp | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo thương hiệu | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo danh mục sản phẩm | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo sản phẩm | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo doanh thu | Tách quyền | `report.sales.read` | Doanh thu theo thời gian |
| Tỉ suất doanh thu/tồn kho | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo danh mục nội bộ | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo doanh thu theo cửa hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo tăng trưởng doanh thu | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo khách hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Thêm chỉ tiêu cửa hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| **Báo cáo đơn hàng** | | | |
| Tổng quan | Khóa |  | Trang cũ của Nhanh, mở ra báo 404; đã tích thử, màn Tổng quan không đổi |
| Trạng thái đơn hàng | Tách quyền | `report.sales.read` |  |
| Theo sản phẩm | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo tỉnh thành, quận huyện | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Đơn hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Lý do khách huỷ | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo nguồn | Tách quyền | `report.sales.read` |  |
| Báo cáo đơn hàng theo người tạo đơn | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo đơn đối soát chưa chuyển tiền | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo tăng trưởng đơn hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo kênh bán | Tách quyền | `report.sales.read` |  |
| Đơn thành công theo thời gian | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo đơn gửi hãng vận chuyển | Khóa | `report.sales.read` | Báo cáo đang khóa, máy chủ đã có số |
| Báo cáo đơn hàng theo danh mục | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo đơn hàng theo giá trị đơn | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| **Bán sỉ** | | | |
| Danh sách phiếu bán sỉ | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo nhân viên bán hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| **Bán lẻ** | | | |
| Theo cửa hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo nhân viên thu ngân | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Chi tiết sản phẩm | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Bán lẻ | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo nguồn khách hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo giá trị hóa đơn | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo chi tiết quẹt thẻ | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo tỉ lệ hóa đơn / khách vào cửa hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo kết ca | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| **Báo cáo tồn kho** | | | |
| Tồn kho | Khóa | `report.inventory.read` | Báo cáo Xuất nhập tồn theo sản phẩm, đang khóa, máy chủ đã có số (bao-cao.md việc 9) |
| Chi tiết XNK | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Tổng XNK | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo hàng tồn theo thời gian | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Danh mục sản phẩm | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Số lượng hàng tồn kho | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Tổng XNK theo cửa hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo chuyển kho chưa xác nhận | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo nhà cung cấp | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo trạng thái từng sản phẩm | Có sẵn quyền | `report.inventory.read` |  |
| Theo trạng thái từng cửa hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Tồn kho theo lô sản phẩm | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo chuyển kho theo sản phẩm | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| **Product** | | | |
| Lượng hàng bán chi tiết | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo ngày | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo khoảng giá | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Sản phẩm | Tách quyền | `report.sales.read` | Báo cáo Bán chạy |
| Tốc độ bán hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo cửa hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Top sản phẩm theo cửa hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo số lượng bán theo màu sắc và kích cỡ | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo bán hàng theo imei | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo doanh thu sản phẩm theo kênh bán | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| **Báo cáo khách hàng** | | | |
| Cấp độ khách hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Tổng quan khách hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Theo sản phẩm | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Tỷ lệ khách hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Lượng khách tạo mới/tạo thẻ | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Nhóm khách hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo sinh nhật khách hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo chu kỳ mua hàng khách hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| **Khuyến mại** | | | |
| Tỉ lệ chiết khấu / doanh thu | Khóa | `report.sales.read` | Báo cáo đang khóa, máy chủ đã có số |
| Quà tặng theo sản phẩm | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Khuyến mại theo sản phẩm | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Quà tặng theo cửa hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Báo cáo khuyến mại theo bảng giá | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| **Báo cáo Zalo** | | | |
| Tin gửi theo ngày | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Đánh giá của khách hàng | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| Tin gửi theo mẫu | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |
| **/report/household** | | | |
| /report/household/book | Khóa |  | Báo cáo đang khóa (`bao-cao.md`) |

## Doanh nghiệp

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **/store/setting** | | | |
| Hạn sử dụng | Khóa |  | Đang khóa ở `cai-dat.md` |
| /store/setting/updatedepotorder | Khóa |  | Lưu thứ tự kho; CRM chưa có |
| **Nhân viên** | | | |
| Phân quyền nhân viên | Có sẵn quyền | `identity.roles.manage` | 3 tab phân quyền. Trên Nhanh không nhóm nào có, kể cả Giám đốc |
| Danh sách nhân viên | Có sẵn quyền | `identity.users.manage` |  |
| Danh sách chi tiêu nhân viên | Khóa |  | Đang khóa ở `cai-dat.md` |
| **/store/template** | | | |
| Danh sách mẫu in | Chờ máy chủ |  | cai-dat.md việc 5 |
| Cài đặt mẫu in | Chờ máy chủ |  | cai-dat.md việc 5 |
| Xóa mẫu in | Khóa |  | Plan Mẫu in chỉ có Về mẫu gốc, không có Xóa |
| **Quản lý chi nhánh** | | | |
| Danh sách chi nhánh | Khóa |  | Đang khóa ở `cai-dat.md` |
| **Quản lý đại lý** | | | |
| Danh sách đại lý | Khóa |  | Đang khóa ở `cai-dat.md` |
| **Nguồn đơn hàng** | | | |
| Quản lý nguồn đơn hàng | Tách quyền | `order.settings.manage` |  |
| **Danh mục sản phẩm** | | | |
| Quản lý danh mục sản phẩm | Tách quyền | `catalog.manage` |  |
| Load | Khóa |  | Tải danh sách danh mục cho ô lọc. CRM: đi theo quyền xem sản phẩm |
| Quản lý danh mục nội bộ | Khóa |  | Đang khóa ở `cai-dat.md` |
| **Nhập dữ liệu từ Excel** | | | |
| Danh mục dữ liệu có thể nhập từ excel | Khóa |  | Đang khóa ở `cai-dat.md` |
| Lịch sử nhập dữ liệu | Khóa |  | Đang khóa ở `cai-dat.md` |
| Tải file import | Khóa |  | Đang khóa ở `cai-dat.md` |

## Cài đặt

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **/setting/store** | | | |
| Cài đặt chung | Tách quyền | `fulfillment.settings.manage` | Địa chỉ lấy hàng; thông tin shop chờ máy chủ |
| Cài đặt bán hàng và XNK | Khóa |  | Riêng hai ô số ngày sửa, xóa phiếu mở cùng kho-hang.md việc 7 |
| Cài đặt nhãn khách hàng, hóa đơn, phiếu XNK | Khóa |  | Đang khóa ở `cai-dat.md` |
| **Zalo** | | | |
| Cài đặt Zalo | Khóa |  | Đang khóa ở `cai-dat.md` |
| Mẫu tin ZNS | Khóa |  | Đang khóa ở `cai-dat.md` |
| Danh sách khách đã theo dõi | Khóa |  | Đang khóa ở `cai-dat.md` |
| Lịch sử gửi tin | Khóa |  | Đang khóa ở `cai-dat.md` |
| **Cài đặt gửi email** | | | |
| Cài đặt gửi email | Khóa |  | Đang khóa ở `cai-dat.md` |
| Hành động gửi email | Khóa |  | Đang khóa ở `cai-dat.md` |
| **Cài đặt gửi SMS** | | | |
| Cài đặt gửi SMS | Khóa |  | Đang khóa ở `cai-dat.md` |
| Hành động gửi SMS | Khóa |  | Đang khóa ở `cai-dat.md` |
| Lịch sử gửi SMS | Khóa |  | Đang khóa ở `cai-dat.md` |
| Gửi tin nhắn SMS | Khóa |  | Đang khóa ở `cai-dat.md` |
| **Cài đặt đơn hàng và vận chuyển** | | | |
| Cài đặt đơn hàng và vận chuyển | Tách quyền | `order.settings.manage`, `fulfillment.settings.manage`, `fulfillment.carrier_accounts.read`, `fulfillment.carrier_accounts.manage` |  |
| **Phân quyền xem dữ liệu** | | | |
| Phân quyền xem dữ liệu | Chờ máy chủ |  | Việc 7 mục 4 |
| **Cài đặt thanh toán** | | | |
| Cổng thanh toán và Bank QR Code | Có sẵn quyền | `payment.settings.manage` | Module Thanh toán trực tuyến (`thanh-toan-truc-tuyen.md`, TT-3) |

## Đồng bộ các sàn TMĐT

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Đồng bộ Lazada.vn** | | | |
| Cấu hình tài khoản đồng bộ Lazada | Khóa |  | CRM chưa nối sàn |
| Quản lý sản phẩm Lazada | Khóa |  | CRM chưa nối sàn |
| Suggest thương hiệu | Khóa |  | CRM chưa nối sàn |
| Đồng bộ tồn kho sang Lazada | Khóa |  | CRM chưa nối sàn |
| Quản lý đơn hàng Lazada | Khóa |  | CRM chưa nối sàn |
| Set trạng thái đơn hàng | Khóa |  | CRM chưa nối sàn |
| Đối soát Lazada | Khóa |  | CRM chưa nối sàn |
| **Đồng bộ Shopee.vn** | | | |
| Cài đặt đồng bộ Shopee | Khóa |  | CRM chưa nối sàn |
| Danh sách sản phẩm Shopee | Khóa |  | CRM chưa nối sàn |
| Đồng bộ tồn sản phẩm sang Shopee | Khóa |  | CRM chưa nối sàn |
| Danh sách đơn hàng Shopee | Khóa |  | CRM chưa nối sàn |
| /ecommerce/shopee/productloadattributescategory | Khóa |  | CRM chưa nối sàn |
| Đối soát Shopee | Khóa |  | CRM chưa nối sàn |
| Đánh giá sản phẩm | Khóa |  | CRM chưa nối sàn |
| **Đồng bộ Sendo.vn** | | | |
| Cài đặt đồng bộ Sendo | Khóa |  | CRM chưa nối sàn |
| Đồng bộ sản phẩm | Khóa |  | CRM chưa nối sàn |
| Đồng bộ đơn hàng | Khóa |  | CRM chưa nối sàn |
| Đối soát Sendo | Khóa |  | CRM chưa nối sàn |
| **Đồng bộ Tiki** | | | |
| Cài đặt tài khoản Tiki | Khóa |  | CRM chưa nối sàn |
| Sản phẩm Tiki | Khóa |  | CRM chưa nối sàn |
| Đồng bộ tồn Tiki | Khóa |  | CRM chưa nối sàn |
| Đơn hàng Tiki | Khóa |  | CRM chưa nối sàn |
| Đối soát Tiki | Khóa |  | CRM chưa nối sàn |
| **Đồng bộ Tiktok** | | | |
| Cài đặt đồng bộ Tiktok Shop | Khóa |  | CRM chưa nối sàn |
| Sản phẩm Tiktok Shop | Khóa |  | CRM chưa nối sàn |
| Đồng bộ tồn Tiktok Shop | Khóa |  | CRM chưa nối sàn |
| Đơn hàng Tiktok Shop | Khóa |  | CRM chưa nối sàn |
| **Chênh lệch đối soát COD** | | | |
| Chênh lệch đối soát COD | Khóa |  | CRM chưa nối sàn |
| Cài đặt đồng bộ sàn TMĐT | Khóa |  | CRM chưa nối sàn |
| Xóa đơn hàng tải từ sàn | Khóa |  | CRM chưa nối sàn |
| **Tài chính sàn TMĐT** | | | |
| Trang tổng quan | Khóa |  | CRM chưa nối sàn |
| Trang tổng quan Shopee | Khóa |  | CRM chưa nối sàn |
| Chi tiết chi phí đơn hàng Shopee | Khóa |  | CRM chưa nối sàn |
| Trả hàng hoàn tiền Shopee | Khóa |  | CRM chưa nối sàn |
| Tiền quảng cáo Shopee | Khóa |  | CRM chưa nối sàn |
| Đơn sàn Shopee | Khóa |  | CRM chưa nối sàn |
| Trang tổng quan Tiktok | Khóa |  | CRM chưa nối sàn |
| Chi tiết chi phí đơn hàng Tiktok | Khóa |  | CRM chưa nối sàn |
| Trả hàng hoàn tiền Tiktok | Khóa |  | CRM chưa nối sàn |
| Tiền quảng cáo Tiktok | Khóa |  | CRM chưa nối sàn |
| Đơn sàn Tiktok | Khóa |  | CRM chưa nối sàn |
| Trang tổng quan Lazada | Khóa |  | CRM chưa nối sàn |
| Chi tiết chi phí đơn hàng Lazada | Khóa |  | CRM chưa nối sàn |
| Trả hàng hoàn tiền Lazada | Khóa |  | CRM chưa nối sàn |
| Đơn sàn Lazada | Khóa |  | CRM chưa nối sàn |
| **Đồng bộ Facebook** | | | |
| Cài đặt Meta Catalog | Khóa |  | CRM chưa nối sàn |
| Sản phẩm Meta Catalog | Khóa |  | CRM chưa nối sàn |
| Đơn hàng từ Messenger Cart | Khóa |  | CRM chưa nối sàn |
| Đồng bộ tồn kho lên FB | Khóa |  | CRM chưa nối sàn |
| **/ecommerce/website** | | | |
| Kênh bán website | Khóa |  | Dừng nhận đơn website nằm ở dòng CRM "Nhận đơn từ website" |

## Media

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Manage** | | | |
| Download | Khóa |  | Không thấy trong giao diện Nhanh |
| Upload | Khóa |  | Không thấy trong giao diện Nhanh. CRM: tải ảnh sản phẩm đi theo "Upload ảnh sản phẩm" |

## Hóa đơn điện tử

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **Cài đặt hóa đơn điện tử** | | | |
| Cài đặt hóa đơn điện tử | Có sẵn quyền | `invoice.settings.manage` | Module Hóa đơn điện tử (`hoa-don-dien-tu.md`, việc 11) |
| **Sản phẩm xuất hóa đơn điện tử** | | | |
| Danh sách sản phẩm xuất hóa đơn điện tử | Có sẵn quyền | `invoice.product.manage` | Module Hóa đơn điện tử (`hoa-don-dien-tu.md`, việc 11) |
| **Hóa đơn điện tử** | | | |
| Tạo hóa đơn điện tử nháp | Có sẵn quyền | `invoice.draft.create` | Module Hóa đơn điện tử (`hoa-don-dien-tu.md`, việc 11); gồm Tạo lại và điền thông tin xuất hóa đơn của đơn |
| Danh sách hóa đơn điện tử | Có sẵn quyền | `invoice.read` | Module Hóa đơn điện tử (`hoa-don-dien-tu.md`, việc 11) |
| Phát hành hóa đơn điện tử | Có sẵn quyền | `invoice.issue` | Module Hóa đơn điện tử (`hoa-don-dien-tu.md`, việc 11); gồm Cập nhật thông tin |
| Xóa hóa đơn điện tử nháp | Có sẵn quyền | `invoice.draft.delete` | Module Hóa đơn điện tử (`hoa-don-dien-tu.md`, việc 11) |

## /business

| Chức năng | Loại | Quyền CRM đang có | Ghi chú |
|---|---|---|---|
| **/business/tool** | | | |
| Tool doanh nghiệp | Khóa |  | CRM chưa có |

## Dòng thêm ở cuối bảng, Nhanh không có

CTV, Hộp chat, Live theo plan từng module. Ngoài ra thêm hai dòng tiền hoàn, vì Nhanh không có dòng nào cho việc này:

| Dòng | Quyền CRM | Tích sẵn cho |
|---|---|---|
| Xem tiền thu hộ và khoản phải hoàn | `cash.cod.read` | Kế toán, Giám đốc |
| Ghi hoàn tiền cho khách | `cash.refunds.record` | Kế toán |

**Dòng của module chỉ CRM có** (điều phối đặt tên 25/12, chủ shop xem lại khi chốt giao diện; ô tích sẵn theo bảng "Quyền của Hộp chat và CTV" ở `phan-quyen.md`). Thứ tự module: Hộp chat, Chăm sóc khách, Cộng tác viên, Live, Tiền hoàn, Tích điểm. Mỗi module có một nhóm chức năng cùng tên. Viết tắt nhóm như mục 7 của tệp nội dung.

| Module | Dòng | Khóa chính | Trạng thái | Tích sẵn cho |
|---|---|---|---|---|
| Hộp chat | Đọc hội thoại | `conversation.read` | ready | GĐ, CHT, TNCS, CS, BH |
| Hộp chat | Trả lời hội thoại | `conversation.reply` | ready | GĐ, CHT, TNCS, CS, BH |
| Hộp chat | Giao hội thoại cho nhân viên khác | `conversation.assign` | ready | GĐ, TNCS |
| Hộp chat | Cài đặt hộp chat | `conversation.settings` | ready | GĐ, TNCS |
| Hộp chat | Kết nối Page | `channel.manage` | ready | GĐ, TNCS |
| Chăm sóc khách | Xem việc và lịch sử chăm sóc | `customer.care.read` | ready | GĐ, CHT, TNCS, CS, BH |
| Chăm sóc khách | Làm việc, ghi kết quả chăm sóc | `customer.care.work` | ready | GĐ, CHT, TNCS, CS, BH |
| Chăm sóc khách | Sửa kịch bản và phản hồi | `customer.care.manage` | ready | GĐ, CHT, TNCS |
| Sự cố giao hàng | Ghi hàng mất/hỏng, kết quả hủy, đóng việc sự cố | `fulfillment.incidents.work` | ready | GĐ, CHT |
| Cộng tác viên | Xem cộng tác viên, hoa hồng, kỳ chi | `affiliate.read` | ready | GĐ, CHT |
| Cộng tác viên | Thêm, sửa, duyệt cộng tác viên | `affiliate.manage` | ready | GĐ, CHT |
| Cộng tác viên | Gắn, đổi cộng tác viên của đơn chưa giao | `affiliate.attribution.manage` | ready | GĐ, CHT |
| Cộng tác viên | Đổi cộng tác viên của đơn đã giao | `affiliate.attribution.override` | ready | GĐ, CHT |
| Cộng tác viên | Duyệt gắn, đổi cộng tác viên, cho tính đơn tạm giữ | `affiliate.attribution.release` | ready |  |
| Cộng tác viên | Soạn quy tắc hoa hồng | `affiliate.rules.manage` | ready | GĐ, CHT |
| Cộng tác viên | Duyệt quy tắc hoa hồng | `affiliate.rules.approve` | ready | GĐ, CHT |
| Cộng tác viên | Điều chỉnh hoa hồng | `affiliate.adjust` | ready | GĐ, CHT |
| Cộng tác viên | Xem số tài khoản nhận tiền | `affiliate.payout_profile.read` | ready | GĐ, CHT |
| Cộng tác viên | Lập kỳ chi | `affiliate.payout.prepare` | ready | KT, GĐ |
| Cộng tác viên | Duyệt kỳ chi | `affiliate.payout.approve` | ready | GĐ |
| Cộng tác viên | Cài đặt cộng tác viên | `affiliate.settings.manage` | ready | GĐ, CHT |
| Live | Vận hành phiên Live | `live.operate` | locked | |
| Tiền hoàn | Xem tiền thu hộ và khoản phải hoàn | `cash.cod.read` | ready | KT, GĐ |
| Tiền hoàn | Ghi hoàn tiền cho khách | `cash.refunds.record` | ready | KT |
| Tích điểm | Tặng, trừ điểm của khách | `customer.points.adjust` | ready |  |
| Website | Cài đặt website | `website.manage` | ready | GĐ |
| Website | Nhận đơn từ website | `order.web_intake.manage` | ready | GĐ |
| Bán tại quầy | Kết ca | `pos.shift` | ready | GĐ, CHT, TNCS, TN |

Người có Lập kỳ chi hoặc Duyệt kỳ chi tự có khóa kèm `affiliate.read` để mở được màn. ID các dòng này có tiền tố `crm/`. Tổng ô mặc định 177 và 103 chỉ đếm 438 dòng của Nhanh.

Hai quyền không có ô riêng: `promotion.read` đi kèm dòng "Cài đặt Coupon (Mã giảm giá)", `fulfillment.read` đi kèm dòng "Danh sách đơn đặt hàng".

**Ô CRM tích sẵn thêm so với Nhanh.** Khởi tạo mặc định gồm cả các ô này.

| Module | Dòng | Thêm cho | Ai chốt |
|---|---|---|---|
| Đơn hàng | Danh sách đơn đặt hàng | KT | chủ shop 26/12 |
| Bán hàng | Thêm hóa đơn bán lẻ | CHT, TN, GĐ | plan `ky-thuat/kenh-ban-quay-may-chu.md`, PR Q-2 |
| Bán hàng | Trả hàng từ hóa đơn bán lẻ | CHT, TN, TNCS, GĐ | plan `ky-thuat/kenh-ban-quay-may-chu.md`, PR Q-4 |

## Quyền CRM có mà Nhanh không có dòng

52 quyền: của CTV, Hộp chat, Live; đi kèm một dòng khác (ghi ở cột Ghi chú phía trên); hoặc của việc chưa có màn. Mở màn nào thì xếp dòng cho màn đó; chưa xếp thì chỉ tài khoản chủ có. `realtime.subscribe` mọi nhân viên đều có, không hiện.

| Quyền | Việc |
|---|---|
| `platform.jobs.manage` | Xem, chạy lại, bỏ việc nền lỗi |
| `platform.health.read` | Xem tình trạng hệ thống |
| `conversation.read` | Đọc hội thoại của Page được giao (Bán hàng nhận từ M4) |
| `catalog.import` | Nhập sản phẩm bằng tệp Excel |
| `platform.files.manage` | Quản trị kho tệp (khôi phục, tình trạng bản sao) |
| `customer.merge` | Gộp hai khách, hoàn tác gộp |
| `customer.import` | Nhập khách bằng tệp Excel |
| `customer.tags.manage` | Tạo, sửa nhãn khách và quy tắc nhãn |
| `order.discount.approve` | Duyệt đơn giảm tay vượt ngưỡng; tự lên đơn giảm vượt ngưỡng không phải chờ |
| `fulfillment.auto_dispatch.manage` | Cài đặt tự gửi hãng (bật/tắt toàn shop, theo hãng, theo kênh; giữ đơn, khung giờ, ngưỡng luật, thẻ chặn/ưu tiên) và xem nhật ký đổi cài đặt |
| `fulfillment.auto_dispatch.go_live` | Chuyển tự gửi từ chạy thử bóng sang gửi thật (chỉ Chủ; Quản lý vẫn tắt, bật chạy bóng, sửa ngưỡng) |
| `fulfillment.quote` | So phí các hãng cho đơn giao từ kho được giao |
| `fulfillment.callbacks.work` | Làm danh sách gọi lại khách giao thất bại: ghi kết quả, nhận việc |
| `inventory.aged.read` | Xem hàng giữ quá hạn của kho được giao |
| `cash.adjust` | Điều chỉnh sổ COD có xem trước và lý do |
| `cash.payments.record` | Ghi phiếu thu, cọc, chuyển khoản trên đơn |
| `cash.refunds.waive` | Đóng khoản hoàn "không hoàn" kèm lý do (khách đồng ý mất cọc) |
| `identity.service_keys.manage` | Tạo, xem, thu hồi khóa dịch vụ của website (khóa hiện một lần) |
| `order.requests.read` | Xem yêu cầu về đơn của khách (hủy, đổi, trả, câu hỏi), ảnh kèm (link có hạn); nhận báo hiệu yêu cầu mới |
| `order.requests.manage` | Trả lời khách, ghi chú nội bộ, đổi trạng thái yêu cầu về đơn |
| `promotion.birthday.manage` | Cài đặt quà sinh nhật, Tạo mã ngay, đánh dấu Đã nhắn, xuất danh sách khách sinh nhật (xem dùng `promotion.read`) |
| `promotion.flash.read` | Xem đợt flash sale và món của đợt (Task 199) |
| `promotion.flash.manage` | Tạo, sửa đợt flash sale nháp; thêm, sửa, bỏ món (giá flash, số suất, giới hạn mỗi khách, phút giữ) (Task 199) |
| `customer.feedback.manage` | Đổi trạng thái góp ý (mới, đã xem, đã trả lời), ghi chú nội bộ (Task 455) |
| `channel.manage` | Kết nối, ngắt kết nối Page, đổi chế độ gửi (chỉ xem / gửi thật), bật trả lời "nhân viên", kiểm sức khỏe kênh (Task 143) |
| `conversation.reply` | Trả lời tin, comment, nhắn riêng, ẩn comment, ghi chú, nhãn, nhận hội thoại, nhắc việc, ghi cuộc gọi trên Page được giao |
| `conversation.assign` | Giao hội thoại cho nhân viên khác trên Page được giao |
| `conversation.settings` | Cài đặt hộp chat của Page: nhãn, mẫu trả lời, quy tắc tự động, khung giờ live, xoay vòng |
| `live.operate` | Theo dõi, kết thúc phiên Live; chốt đơn từ comment Live, nhắc khách thiếu địa chỉ (cần thêm `order.create`) |
| `report.exports.manage` | Xem, tải lần chạy và tệp xuất của mọi nhân viên, chỉ ở họ báo cáo mà người đó đọc được toàn shop: bán hàng cần `report.sales.read` toàn shop, tồn cần `report.inventory.read` toàn shop, khách cần `customer.export` (Task 225; review độc lập M6, Task 244) |
| `catalog.launch.publish` | Hiện hàng loạt sản phẩm nháp đủ điều kiện lên kệ, ẩn lại sản phẩm đang bán (đêm mở; Task 260, 261) |
| `inventory.stocktake.opening` | Tạo, đăng, kiểm lại phiên kiểm kho mở sổ của kho trống được giao (đếm thêm dùng `inventory.stocktake`; Task 260, 262) |
| `inventory.legacy_return.create` | Nhập hàng hoàn của đơn cũ (trước CRM) vào kho được giao bằng phiếu nhập có mã tham chiếu duy nhất, xem danh sách (Task 260, 264) |
| `fulfillment.unmatched.read` | Xem sự kiện hãng của vận đơn ngoài hệ thống (mã vận đơn, hãng, số lần; không dữ liệu khách; Task 260, 265) |
| `conversation.t2.read` | Xem báo cáo đối chiếu tin khi chạy chỉ xem (T2) của Page được giao (Task 260, 266) |
| `channel.golive` | Mở gửi Page cùng lúc bật tự động, trả Page về chỉ xem (Task 260, 267) |
| `order.fallback.import` | Tải mẫu bảng tính đơn dự phòng, nhập lại đơn ghi tay khi CRM gặp sự cố (Task 260, 268) |
| `reporting.launch.read` | Xem báo cáo sẵn sàng dữ liệu, lượt chạy đêm mở, theo dõi 14 ngày sau mở bán (Task 260, 269–271) |
| `reporting.launch.run` | Bắt đầu, kết thúc các bước của đêm mở, đánh giá mốc đi/dừng (Task 260, 270) |
| `reporting.launch.decide` | Tạo lượt chạy đêm mở, quyết đi/dừng, mở bán, đóng theo dõi; chỉ người quyết của lượt chạy (Q25; Task 260, 270, 271) |
| `affiliate.read` | Xem CTV, hoa hồng, kỳ chi, báo cáo CTV (không thấy SĐT, số tài khoản) |
| `affiliate.manage` | Tạo, sửa, xác thực, duyệt, tạm dừng, đóng CTV; đổi mã; nhập hồ sơ nhận tiền |
| `affiliate.attribution.manage` | Xử lý đơn tạm giữ; gắn, đổi CTV của đơn chưa giao |
| `affiliate.attribution.override` | Đổi CTV của đơn đã giao, hủy hay hoàn |
| `affiliate.attribution.release` | Cho tính đơn tạm giữ; duyệt, từ chối đề nghị gắn, đổi CTV của người khác |
| `affiliate.rules.manage` | Soạn quy tắc hoa hồng (nháp) |
| `affiliate.rules.approve` | Duyệt, ngừng quy tắc hoa hồng |
| `affiliate.adjust` | Ghi bút toán điều chỉnh hoa hồng có lý do |
| `affiliate.payout.prepare` | Lập, làm mới, hủy kỳ chi |
| `affiliate.payout.approve` | Duyệt kỳ chi, xuất bảng chuyển khoản, ghi đã trả hay lỗi, duyệt hồ sơ nhận tiền |
| `affiliate.payout_profile.read` | Xem số định danh, số tài khoản đầy đủ (mỗi lần ghi nhật ký) |
| `affiliate.settings.manage` | Cài đặt chương trình, điều khoản, xác nhận thuế, mở khóa kỳ chi, xóa dữ liệu cá nhân |
