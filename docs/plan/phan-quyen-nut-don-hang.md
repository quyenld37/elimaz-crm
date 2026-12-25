# Phân quyền, màn Đơn hàng: nút → dòng bảng → khóa quyền

Bước 1 của việc 1 (`ky-thuat/phan-quyen-man-hinh.md`). Dòng lấy từ `phan-quyen-bang-khop.md`, khóa mới lấy từ bảng
"Khóa quyền mới" ở `ky-thuat/phan-quyen-may-chu.md`. Cột "Đang kiểm" là mã trên `main` lúc lập bảng (25/12/2026).

Trạng thái: đã chốt (kỹ thuật, điều phối 25/12/2026).

Viết tắt: DS = danh sách đơn, CT = chi tiết đơn, menu = menu trạng thái của đơn (nút Trạng thái ở DS, Thao tác ở CT).

## Vào màn

| Chỗ | Dòng của bảng | Khóa | Đang kiểm |
|---|---|---|---|
| `/don`, `/don/:id`, hộp chi tiết | Danh sách đơn đặt hàng | `order.read` (kèm `fulfillment.read`) | `order.read` |
| `/don/tra-hang` | Danh sách hóa đơn trả hàng | `order.return.read` | `order.read` |
| `/don/lich-su-sua-xoa` | Danh sách đơn hàng đã bị xóa | `order.deleted.read` (PQ-1 thêm ở máy chủ) | `order.read` |

## Thêm, sửa, menu trạng thái

| Nút, mục | Dòng của bảng | Khóa | Đang kiểm |
|---|---|---|---|
| Thêm mới (DS), Lưu và Lưu và in của đơn mới, Tạo đơn cho khách (menu SĐT) | Thêm đơn hàng | `order.create` | nút mờ kèm Tooltip "Cần quyền tạo đơn" |
| Sửa; tab Xác nhận; Lưu và Lưu và in của đơn đang sửa | Sửa đơn hàng | `order.update` | `order.update` (menu) |
| Ô Nhân viên bán hàng, Nguồn đơn hàng (CT) | Sửa đơn hàng | `order.update` | khóa mờ |
| Ô Phí ship báo khách, Lấy theo phí HVC (tab Gửi) | Sửa đơn hàng | `order.update` | khóa mờ |
| Copy đơn hàng | Copy đơn hàng | `order.copy` và `order.create` | `order.create` |
| Thêm ghi chú (CT); ô Ghi chú CSKH (form) | Sửa ghi chú đơn hàng | `order.note` | `order.update` |
| Ô Chiết khấu từng dòng và cả đơn | Cho tự sửa chiết khấu | `order.discount` | không kiểm |
| Ô Giá bán trong form | Cho phép sửa giá khi tạo đơn | `order.price` | không kiểm |
| Xác nhận đơn hàng; Xác nhận (thanh chọn nhiều); trạng thái Đã xác nhận khi lưu | Xác nhận đơn hàng | `order.confirm` | `order.confirm` (thanh chọn: nút mờ) |
| Xác nhận đơn hàng ở đơn đã hủy (mở lại) | Xác nhận đơn hàng | `order.confirm` | `order.confirm` |
| Chờ xác nhận, Bỏ chờ khách; trạng thái Chờ xác nhận, Hết hàng, Mới khi lưu | Đổi trạng thái và ngày giao hàng | `order.cancel` | `order.confirm` |
| Hủy đơn (chưa gửi hãng) | Đổi trạng thái và ngày giao hàng | `order.cancel` | `order.cancel` |
| Báo hãng vận chuyển hủy đơn | Hủy đơn hàng đã gửi HVC | `order.cancel` và `fulfillment.cancel` | `order.cancel` |
| Báo hãng hoàn hàng; Đã nhắn SPX | Hủy đơn hàng đã gửi HVC (theo khóa của API) | `fulfillment.cancel` | `fulfillment.cancel` |
| Xóa | Xóa đơn đặt hàng | `order.delete` | `order.delete` |

## Gửi hãng, in, đóng gói

| Nút, mục | Dòng của bảng | Khóa | Đang kiểm |
|---|---|---|---|
| Gửi sang hãng vận chuyển (menu, nút chính, tab Gửi, thanh chọn nhiều, hộp gửi nhiều) | Gửi đơn hàng sang hãng vận chuyển; đơn chưa xác nhận cần thêm Xác nhận đơn hàng | `fulfillment.ship` (+ `order.confirm`) | có; thanh chọn và tab Gửi: nút mờ |
| Gửi sang hãng ở đơn đã hủy (mở lại rồi gửi) | như trên | `fulfillment.ship` + `order.confirm` | chỉ `fulfillment.ship` |
| Bảng giá vận chuyển, Tính lại phí | đi kèm Gửi đơn hàng sang hãng | `fulfillment.quote` | không kiểm |
| Kiểm tra với hãng; Xem hành trình đơn; khối Vận chuyển | Danh sách đơn đặt hàng (khóa kèm) | `fulfillment.read` | `fulfillment.read` (menu) |
| In đơn (CT, tab Gửi, thanh chọn nhiều), Lưu và in, In n đơn sau khi gửi, khối In phiếu gửi của tab In & đóng gói | In nhãn đơn hàng | `fulfillment.print` | không kiểm |
| Chuyển Đang đóng gói sau khi in | Xác nhận nhặt hàng và Đóng gói | `fulfillment.pack` | `fulfillment.pack` |

## Trả hàng, hoàn tiền

| Nút, mục | Dòng của bảng | Khóa | Đang kiểm |
|---|---|---|---|
| Tạo phiếu trả hàng (menu); Thêm mới (DS Trả hàng); Xóa phiếu | Trả hàng từ đơn hàng online | `order.return` | `order.return` (DS Trả hàng: mục mờ) |
| Nhận hàng hoàn; Nhận hàng (phiếu); Trạng thái đơn trả "Thành công" | Nhập kho đơn hàng | `order.return.receive` | có; hiện mờ |
| Ghi hoàn tiền, Ghi lại hoàn tiền, chọn cách trả | Ghi hoàn tiền cho khách (dòng thêm cuối bảng) | `cash.refunds.record` | `cash.refunds.record` |
| **In** (menu phiếu ở DS Trả hàng) | Danh sách hóa đơn trả hàng (chốt: xem được thì in được) | `order.return.read` | không kiểm |

## Khách và SĐT

| Nút, mục | Dòng của bảng | Khóa | Đang kiểm |
|---|---|---|---|
| Xem hồ sơ, tên khách bấm được (CT) | Chi tiết khách hàng (module Khách) | `customer.detail` | `customer.read` |
| Gọi điện (menu SĐT), SĐT bấm gọi (CT), Sao chép số | Hiển thị số điện thoại khách hàng | `customer.phone.read` (máy chủ che, màn đọc `isMasked`) | không kiểm |

## Không cần khóa riêng

Đi theo quyền vào màn: Xem chi tiết, Đơn trước, Đơn sau, Đóng, tab, bộ lọc, ô tìm, chọn cột, phân trang, chọn đơn, Bỏ
chọn, Lọc đơn của khách, Sao chép tin, Đổi khách và Bỏ mã giảm giá trong form (đi theo nút Lưu), liên kết đơn nghi
trùng và đơn gốc. Mục khóa (chức năng chưa làm) giữ nguyên ổ khóa. Thanh giả lập hãng (`CarrierSim`) chỉ có ở dữ liệu
giả.

## Đã chốt (kỹ thuật, điều phối 25/12/2026)

- In phiếu trả hàng dùng `order.return.read`.
- Báo hãng vận chuyển hủy đơn đòi cả `order.cancel` và `fulfillment.cancel`; PQ-1 cũng kiểm cả hai khi đơn đã gửi hãng.
- Lịch sử sửa xóa dùng khóa mới `order.deleted.read`.
- SĐT bị che: màn không gửi số có dấu `*` trong mọi trường hợp. Sửa đơn mà không gõ lại số thì thân gửi đi không có
  `shipAddress.phone`; PQ-6 cho bỏ trường này, hiểu là giữ số cũ.
- Đơn copy và đơn mới cho khách cũ khi SĐT che (điều phối 25/12/2026, giao PQ-6): ô SĐT hiện số che, không bắt gõ lại.
  1. Chưa gõ lại: thân `createOrder` không có `shipAddress.phone`. Máy chủ tự lấy số thật, theo thứ tự:
     - `phoneFromOrderId` (trường mới, tùy chọn): SĐT người nhận của đúng đơn đó. Đơn phải của `customerId`, không thì
       422 `source_order_not_found`. Màn gửi khi số che trong ô lấy từ một dòng đơn.
     - `copiedFromOrderId` mà khách vẫn là khách của đơn gốc: SĐT giao của đơn gốc.
     - Còn lại theo `customerId`: địa chỉ mặc định (hồ sơ gộp: mặc định của hồ sơ gốc trước), không có thì địa chỉ
       thêm gần nhất, không có địa chỉ thì SĐT của khách.
  2. Gõ số mới thì gửi số mới. Khách mới (khách lạ) vẫn bắt buộc có SĐT. Số có dấu `*` gửi lên → 422 `phone_masked`.
  3. Số che đang hiện phải đúng là số máy chủ sẽ lấy. Màn không biết chắc (khách không có địa chỉ mà có nhiều SĐT) thì
     để trống ô, bắt nhập. Hợp đồng chưa có `addressId` trong `createOrder` nên màn không gửi.
  4. Đổi khách: xóa số che khỏi ô, thôi gửi `phoneFromOrderId` và `copiedFromOrderId`, kể cả chọn lại đúng khách cũ.
- "Tạo đơn cho khách" khi không có `customer.detail`: tên, địa chỉ điền từ đúng dòng đang mở (giữ trong bộ nhớ, không
  vào đường link hay lịch sử trình duyệt), không gọi `getCustomer`. Có `customer.detail` thì hồ sơ tải xong điền địa
  chỉ mặc định của khách đè lên, khi đó số che là số của khách và không gửi `phoneFromOrderId`.
- Giá bán, chiết khấu: thiếu `order.price`, `order.discount` thì hiện dạng chữ. `order.price` máy chủ chưa có (PR 7
  của Đơn hàng).

## Khác Nhanh (báo chủ shop ở Việc 7)

Tài khoản Thủ kho, so với mục 5 của `docs/luong-nhanh/phan-quyen.md`. CRM ẩn theo ô đã tích (luật L5).

| Mục | Nhanh (thử 23/12) | CRM |
|---|---|---|
| Báo hãng vận chuyển hủy đơn | Vẫn thấy dù không được tích | Ẩn |
| Tạo phiếu trả hàng | Vẫn thấy, bảng quyền không tích cho Thủ kho | Ẩn |
| Nút không còn mục nào (In đơn) | Vẫn còn, bấm ra hộp rỗng | Ẩn cả nút |
