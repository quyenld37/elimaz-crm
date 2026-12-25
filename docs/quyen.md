# Bảng quyền của CRM

Bảng chuẩn duy nhất của mọi khóa quyền (kế hoạch M1, A9). Mã: `identity.Permissions` (loại phạm vi) và
`identity.DefaultRoles` (vai trò mẫu nhận) trong `internal/modules/identity`. Test `TestPermissionsDoc_MatchesCode`
đòi bảng này và mã khớp nhau từng dòng.

Luật cho mốc sau: chỉ **thêm** dòng (và thêm quyền vào `Permissions`, `DefaultRoles`); không khai lại quyền đã có,
không đổi loại phạm vi của quyền đã có (ngoại lệ đã duyệt: Task 315 lượt 2 chuyển sáu quyền quản trị sang `toàn shop`).
Quyền mới ghi chính sách áp cho cả shop (cài đặt shop, giá chung, mã giảm giá, phí ship, kết nối kênh…) hay quản
trị nhân viên, vai trò, nền tảng là loại `toàn shop`.

- **Loại phạm vi** `none`: quyền không gắn với đích; có hiệu lực toàn shop khi nhân viên có quyền này trong **bất kỳ**
  gán vai trò nào (gán theo một kho, một Page cũng được; Task 315). `theo đích: <loại>`: grant `all` hoặc grant đúng
  đích (một Page, một kho) cho quyền trên đích đó. Phạm vi chỉ thu hẹp quyền theo đích.
- **Loại phạm vi** `toàn shop` (quyền quản trị, Task 315 lượt 2): chỉ có hiệu lực từ gán vai trò **toàn shop**
  (`all`). Gán vai trò có quyền này cho một kho hay một Page vẫn lưu được (không lỗi), nhưng quyền quản trị của gán đó
  không có hiệu lực; các quyền khác của vai trò vẫn có. API trả kèm cảnh báo `admin_needs_shop_scope` ("Quyền quản
  trị chỉ hiệu lực khi gán toàn shop") ở `StaffMember.warnings` (danh sách nhân viên, sau khi gán) và `Me.warnings`;
  `Me.grants` chỉ liệt kê grant có hiệu lực. Ví dụ: Chủ gán theo kho A đọc sản phẩm, ghi phiếu kho A, nhưng không
  quản lý nhân viên, không xem nhật ký, không vào mục nền tảng.
- Quyền quản trị (loại `toàn shop`) hiện có: `identity.users.manage`, `identity.roles.manage`, `platform.jobs.manage`,
  `platform.health.read`, `platform.files.manage`, `audit.read`; chính sách toàn shop của M2: `order.settings.manage`,
  `order.source.manage` (PQ-2), `promotion.manage`; của M3: `fulfillment.carrier_accounts.manage`, `fulfillment.settings.manage`; của M5:
  `identity.service_keys.manage`, `order.web_intake.manage`, `content.read`, `content.manage`, `promotion.flash.manage`;
  của M6: `report.export`, `report.exports.manage`, `customer.export` (xuất, tệp xuất của người khác, danh sách khách:
  Q13, Q14 của kế hoạch M6); của M7: `reporting.launch.run`, `reporting.launch.decide` (đêm mở, QĐ-260-2); tự gửi hãng (Task 580):
  `fulfillment.auto_dispatch.manage`, `fulfillment.auto_dispatch.go_live`; của Cài đặt: `shop.settings.manage`,
  `print.templates.manage`.
- **Quyền `web.*` chỉ khóa dịch vụ giữ** (Task 189, ADR-18): khóa của website (`ek_…`, header `Authorization`) chỉ mang
  các quyền `web.*` được cấp lúc tạo (mã: `identity.ServiceKeyPermissions`, không thuộc `identity.Permissions`); không
  vai trò nhân viên nào nhận được chúng (vai trò tự định nghĩa → `unknown_permission`), và khóa không nhận quyền nào
  ngoài `web.*` (`permission_not_allowed_for_key`). Route `/api/v1/web/*` chỉ nhận khóa, route của nhân viên không nhận khóa.
- **Lên đơn giữ hàng theo phạm vi kho** (Task 411, quyết định 19/11 cho phát hiện D-02): `order.create` vẫn là loại
  `none` (vào màn Lên đơn, kiểm mã giảm giá, kiểm đơn trùng như cũ), nhưng lúc tạo đơn (`POST /api/v1/orders`) kho giữ
  hàng của đơn — `warehouseId` gửi lên, bỏ trống là kho chính — phải nằm trong phạm vi của chính quyền `order.create`:
  gán vai trò **toàn shop** hoặc gán **theo đúng kho đó**. Ngoài phạm vi (gán theo kho khác, chỉ gán theo một Page, kho
  không có) → 403 `forbidden`, không tạo đơn, không giữ hàng; yêu cầu không lưu theo `Idempotency-Key` (được cấp kho
  rồi gửi lại cùng khóa thì xử lý lại). Chủ shop, Quản lý gán toàn shop không bị ảnh hưởng. Mã: `identity.GrantedAt`.
- **Phiếu đổi hàng cần quyền lên đơn ở kho của đơn gốc** (Task 436, quyết định 21/11 cho phát hiện B-06 của review
  độc lập M2): phiếu đổi (`POST /api/v1/orders/{id}/returns`, `kind: exchange`) tạo một đơn thay thế giữ hàng ở kho của
  đơn gốc (không chọn kho) và có thể thẳng `confirmed`. Ngoài `order.return` của route, người tạo phải có `order.create`
  ở kho đó (gán toàn shop hoặc theo đúng kho), như luật lên đơn ở trên. Không có → 403 `forbidden`, không phiếu, không
  giữ hàng, không lưu theo `Idempotency-Key`. Không đòi thêm `order.confirm`: tạo đơn `confirmed` qua `POST
  /api/v1/orders` cũng chỉ cần `order.create`. Phiếu khách trả hàng (`customer_return`, không tạo đơn) chỉ cần
  `order.return`. Màn Đơn khóa lựa chọn "Đổi hàng" khi nhân viên không có `order.create` ở gán nào. Mã:
  `exchangeWarehouseAllowed` (`internal/httpapi/handlers_order_returns.go`).
- **Địa chỉ gợi ý của đơn** (Đơn hàng PR 8): `GET /api/v1/orders/{id}` cần `order.read`; trường `suggestedAddress` lấy từ
  hồ sơ khách nên chỉ trả khi có thêm `customer.detail` (từ PQ-1, trước là `customer.read`) và `order.update`.
- **Lịch sử mua của khách** (KH-3): `GET /api/v1/customers/{id}/purchases` cần cả `customer.detail` (route) và
  `order.read` (handler `ListCustomerPurchases`), vì trả dữ liệu đơn. Thiếu một trong hai → 403 `forbidden`.
- Không cần quyền nào, chỉ cần đăng nhập và tài khoản không bị khóa (`x-authenticated`, Task 315): `GET /api/v1/me`;
  từ Cài đặt CD-1 thêm dữ liệu danh mục không nhạy cảm mà form đơn, Cài đặt chung và phiếu in đều cần:
  `GET /api/v1/admin-units` (tỉnh, xã) và `GET /api/v1/settings/shop` (thông tin shop); từ CD-3 thêm
  `GET /api/v1/settings/print-templates` (mẫu in đang dùng: ai in phiếu cũng cần, không có dữ liệu khách); từ PQ-1
  thêm `GET /api/v1/traffic-sources` (nguồn đơn).
- **Tách khóa Đơn hàng, Khách hàng, Báo cáo** (PQ-1, migration `0824`): vai trò đang có khóa cũ nhận khóa mới tách ra
  từ nó, kể cả vai trò tự định nghĩa. Bốn chỗ không cấp thêm nên có vai trò mất việc cũ: vai trò chỉ có
  `order.confirm` không còn đặt được trạng thái chờ (cần `order.cancel`); vai trò chỉ có `order.cancel` không hủy được
  đơn đã gửi hãng (cần `fulfillment.cancel`); vai trò chỉ có `order.duplicates.resolve` cũng vậy khi hủy đơn trùng đã
  gửi hãng; vai trò chỉ có `customer.read` (Kho, Kế toán) không còn xem danh sách khách đã xóa (cần
  `customer.delete`). Câu "không ai mất việc đang làm được" ở đầu tệp `0824` chưa đủ, theo đoạn này. Mọi route để nhân
  viên hủy đơn kiểm hãng bằng `carrierCancelAllowed` (`internal/httpapi/handlers_order_cancel.go`).
- **Khóa `order.price`** (PQ-1, migration `0827`): trước đó ai lên, sửa được đơn cũng gõ được giá bán, nên vai trò đang có
  `order.create` hay `order.update` nhận khóa này. Đơn sao chép mang giá đã sửa của đơn gốc, mà người sao chép không có
  khóa, thì bị từ chối 403 khi giá đó khác giá niêm yết hiện tại.
- **Tách khóa Sản phẩm, Kho hàng, Cài đặt** (PQ-2, migration `0832`): vai trò đang có khóa cũ nhận khóa mới tách ra từ
  nó, kể cả vai trò tự định nghĩa. Hai khóa phiếu nhà cung cấp cấp từ cả `inventory.documents.create` lẫn
  `inventory.documents.post`, vì người chỉ ghi sổ vẫn phải ghi sổ được phiếu của nhà cung cấp; tự khóa đó không cho lập
  phiếu, lập phiếu vẫn cần `inventory.documents.create`. Hai chỗ cố ý không cấp thêm, vì như vậy là mở rộng quyền: danh
  sách sản phẩm đã xóa chuyển từ `catalog.read` sang `catalog.delete`; địa chỉ lấy hàng của kho chuyển từ
  `fulfillment.settings.manage` sang `shop.settings.manage` (khóa này đã cấp ở `0817`, nên vai trò bị gỡ nó từ đó đến nay
  thì không còn sửa địa chỉ lấy hàng).
- **Vai trò mẫu**: `owner` Chủ, `manager` Quản lý, `sale` Bán hàng, `warehouse` Kho, `accountant` Kế toán,
  `affiliate_manager` Quản lý CTV. Vai trò
  chủ shop đã sửa (`customized`) không được thêm quyền tự động, trừ `owner` luôn đủ mọi quyền. Mỗi lần `migrate` xong,
  CRM đồng bộ vai trò mẫu cho mọi shop (`identity.SyncDefaultRoles`): shop chưa có vai trò mẫu nhận đủ; quyền mới thêm
  vào bảng này vào các vai trò mẫu chưa sửa; vai trò đã sửa và vai trò tự định nghĩa không đổi.
- Gán vai trò cho một nhân viên: người gán phải có mọi quyền của vai trò đó trên đúng phạm vi gán (quyền `none`: người
  gán có nó ở bất kỳ grant nào, vì nó có hiệu lực toàn shop với cả hai bên; quyền `toàn shop`: người gán có nó ở gán
  toàn shop, dù gán theo kho); không ai sửa quyền hay khóa chính mình;
  không khóa hay gỡ `owner` của Chủ còn hoạt động cuối cùng (PQ07).

## Vai trò tự định nghĩa

Task M1-56 (Q35), quyền `identity.roles.manage`; màn "Vai trò" của bàn điều khiển.

- Tạo vai trò từ danh sách quyền có sẵn (`GET /api/v1/identity/permissions`, nhãn tiếng Việt ở
  `identity.PermissionCatalog`); khóa tự sinh `custom_` + 8 ký tự; tên không trùng (không phân biệt hoa thường, kể cả
  vai trò đã lưu trữ). Phạm vi (toàn shop, một kho, một Page) chọn khi gán vai trò cho người ở màn Nhân viên.
- Mỗi quyền **thêm vào hay gỡ khỏi** một vai trò, người sửa phải có quyền đó ở phạm vi toàn shop (`all`); vì vậy không
  ai tự nâng quyền bằng cách sửa vai trò mình đang giữ. Quyền lạ → `unknown_permission`.
- Vai trò `owner` (Chủ) không sửa, không lưu trữ được (`owner_role_locked`); luôn đủ mọi quyền.
- Sửa một vai trò mẫu đặt `customized`: bản cập nhật sau (`SyncDefaultRoles`) không thêm lại quyền đã gỡ.
- Lưu trữ khi không còn nhân viên đang hoạt động nào giữ (`role_in_use`). Lưu trữ là gỡ mọi quyền của vai trò, nên
  người lưu trữ cũng phải có mọi quyền đó ở toàn shop. Vai trò đã lưu trữ không gán mới được (`role_archived`), không
  sửa được, và **không cho quyền** (người bị khóa còn giữ nó, được mở lại, không lấy lại quyền); gỡ gán cũ vẫn được.
- Sửa, lưu trữ mang `version` (`version_conflict`); mỗi lần ghi có một dòng audit `identity.role.*` với danh sách quyền
  trước và sau.

| Khóa | Loại phạm vi | Mốc đặt ra | Vai trò mẫu nhận | Việc |
|---|---|---|---|---|
| `realtime.subscribe` | none | M0 | owner, manager, sale, warehouse, accountant, affiliate_manager | Mở luồng tin báo thời gian thực |
| `audit.read` | toàn shop | M0 | owner, manager | Xem nhật ký thao tác |
| `platform.jobs.manage` | toàn shop | M0 | owner | Xem, chạy lại, bỏ việc nền lỗi |
| `platform.health.read` | toàn shop | M0 | owner | Xem tình trạng hệ thống |
| `identity.users.manage` | toàn shop | M0 | owner | Quản lý nhân viên: tạo, gán vai trò, khóa, mở |
| `conversation.read` | theo đích: page | M0 | owner, manager, sale | Đọc hội thoại của Page được giao (Bán hàng nhận từ M4) |
| `catalog.read` | none | M1 | owner, manager, sale, warehouse, accountant, affiliate_manager | Xem danh sách sản phẩm, giá bán, danh mục, thuộc tính, nhãn (giá nhập, giá vốn cần `catalog.cost.read`) |
| `catalog.manage` | none | M1 | owner, manager | Khóa kèm của việc sửa sản phẩm (`updateProduct`): không tự cho sửa gì, handler đòi thêm `catalog.update`, `catalog.status` theo trường đổi (PQ-2) |
| `catalog.import` | none | M1 | owner, manager | Nhập sản phẩm bằng tệp Excel: bao gồm tạo, sửa và đổi trạng thái mẫu (cột Trạng thái), không đòi `catalog.create`, `catalog.update`, `catalog.status`; muốn mở cho nhân viên thì phải kiểm thêm `catalog.status` trước (PQ-2). Tải tệp lên và áp bản nhập cần thêm `catalog.cost.read` vì tệp ghi, xóa được giá nhập |
| `catalog.cost.read` | none | Sản phẩm SP-2 | owner, manager, warehouse | Xem giá nhập, giá vốn của sản phẩm; gõ, sửa, bỏ giá nhập (cùng `catalog.create` hay `catalog.update`). Thiếu quyền: API sản phẩm không trả `costPrice`, `avgCost`; tổng tồn (`getInventoryStockTotals`) không trả `costValue`, `missingCost`, `missingCostRows`; báo cáo tồn (`getInventoryStock`, cả kết quả chạy nền người khác mở) không trả `costValue`; gửi `costPrice` → 403, không ghi gì; ghi sổ phiếu nhập kèm `updateImportPrice` → 403; Tổng quan không trả `profit`, `missingCost` (doanh số trừ lợi nhuận ra giá vốn) (KHO-2) |
| `order.create` | none | M1 | owner, manager, sale | Tạo đơn |
| `order.read` | none | M1 | owner, manager, sale, warehouse, accountant, affiliate_manager | Xem đơn (Kho nhận từ M2) |
| `files.upload` | none | M1 | owner, manager, sale, accountant | Tải ảnh, tệp lên kho tệp (Kế toán nhận từ M3: tải bảng kê COD; Bán hàng nhận từ M4: gửi ảnh cho khách) |
| `platform.files.manage` | toàn shop | M1 | owner | Quản trị kho tệp (khôi phục, tình trạng bản sao) |
| `inventory.suppliers.manage` | none | M1 | owner, manager, warehouse | Quản lý danh bạ nhà cung cấp |
| `identity.roles.manage` | toàn shop | M1 | owner | Tạo, sửa, lưu trữ vai trò tự định nghĩa (Task M1-56) |
| `inventory.read` | theo đích: warehouse | M1 | owner, manager, sale, warehouse, accountant | Khóa kèm của các màn kho: xem kho, nhà cung cấp, sổ kho, kiểm kho mở sổ của kho được giao; từng danh sách cần khóa riêng bên dưới (PQ-2) |
| `inventory.documents.create` | theo đích: warehouse | M1 | owner, manager, warehouse | Soạn, hủy nháp phiếu nhập, xuất, hàng lỗi; phiếu của nhà cung cấp cần thêm `inventory.receipt.create` hay `inventory.supplier_return.create` (PQ-2) |
| `inventory.documents.post` | theo đích: warehouse | M1 | owner, manager, warehouse | Ghi sổ phiếu kho (lưu phiếu nhập, xuất cần cả `inventory.documents.create`; Kho nhận từ KHO-1); khóa kèm của việc sửa phiếu đã ghi sổ (KHO-5), cần thêm khóa sửa theo loại phiếu; xóa phiếu dùng `inventory.documents.delete` (PQ-2). Phiếu điều chỉnh còn cần `inventory.stocktake.apply` |
| `inventory.stocktake` | theo đích: warehouse | M1 | owner, manager, warehouse | Đếm kiểm kho |
| `inventory.stocktake.apply` | theo đích: warehouse | M1 | owner, manager | Áp chênh lệch kiểm kho vào sổ; soạn, ghi dòng, ghi sổ phiếu điều chỉnh (cùng quyền của phiếu kho) |
| `fulfillment.read` | theo đích: warehouse | M1 | owner, manager, sale, warehouse, accountant | Xem vận đơn của kho được giao |
| `fulfillment.ship` | theo đích: warehouse | M1 | owner, manager, sale, warehouse | Tạo, gửi vận đơn từ kho được giao |
| `customer.read` | none | M2 | owner, manager, sale, warehouse, accountant | Xem, tìm danh sách khách (hồ sơ cần `customer.detail`) |
| `customer.write` | none | M2 | owner, manager, sale | Sửa hồ sơ khách, danh tính, địa chỉ, ghi chú, gắn nhãn |
| `customer.detail` | none | Phân quyền PQ-1 | owner, manager, sale, warehouse, accountant | Xem hồ sơ khách, dòng thời gian, thống kê giao hàng; lịch sử mua cần thêm `order.read` |
| `customer.create` | none | Phân quyền PQ-1 | owner, manager, sale | Thêm khách hàng |
| `customer.delete` | none | Phân quyền PQ-1 | owner, manager, sale | Xóa, khôi phục khách; xem danh sách khách đã xóa |
| `customer.merge` | none | M2 | owner, manager | Gộp hai khách, hoàn tác gộp |
| `customer.import` | none | M2 | owner, manager | Nhập khách bằng tệp Excel |
| `customer.tags.manage` | none | M2 | owner, manager | Tạo, sửa nhãn khách và quy tắc nhãn |
| `order.update` | none | M2 | owner, manager, sale | Sửa đơn (kiểm phiên bản); ghi chú cần `order.note`, đổi giảm tay cần thêm `order.discount`, đổi giá bán cần thêm `order.price` |
| `order.confirm` | none | M2 | owner, manager, sale | Xác nhận đơn, chốt đơn nháp, mở lại đơn đã hủy (ADR-51) |
| `order.cancel` | none | M2 | owner, manager, sale | Hủy đơn, xử lý yêu cầu hủy, đặt trạng thái chờ khách; hủy đơn đã gửi hãng cần thêm `fulfillment.cancel` ở kho của đơn (PQ-1) |
| `order.delete` | none | Đơn hàng PR 3 | owner | Xóa đơn chưa gửi hãng hoặc đơn hủy không còn vận đơn (không khôi phục); xem Lịch sử sửa xóa cần `order.deleted.read` |
| `order.copy` | none | Phân quyền PQ-1 | owner, manager, sale | Sao chép đơn: `createOrder` có `copiedFromOrderId`, cùng `order.create` (kiểm trong handler) |
| `order.note` | none | Phân quyền PQ-1 | owner, manager, sale | Thêm ghi chú đơn |
| `order.discount` | none | Phân quyền PQ-1 | owner, manager, sale | Tự sửa chiết khấu: giảm tay cho đơn, cho dòng khi tạo, sửa đơn, tạo đơn thay thế của phiếu đổi (kiểm trong handler). Thiếu quyền vẫn sửa được phần khác của đơn đang có giảm tay; mã giảm giá không tính là giảm tay |
| `order.price` | none | Phân quyền PQ-1 | owner, manager, sale | Sửa giá sản phẩm khi lên, sửa đơn: `unitPrice` khác giá niêm yết (đơn mới, dòng mới, đơn sao chép) hay khác giá đang lưu (dòng đang có), kiểm trong handler và module `order`. Thiếu quyền vẫn sửa được phần khác của đơn đang có giá gõ tay, kể cả khi giá niêm yết đã đổi. Đơn thay thế của phiếu đổi dùng chung chỗ kiểm; hợp đồng chưa có ô giá cho đơn này |
| `order.deleted.read` | none | Phân quyền PQ-1 | owner, manager, sale, warehouse, accountant, affiliate_manager | Xem danh sách đơn đã xóa (Lịch sử sửa xóa) |
| `order.return.read` | none | Phân quyền PQ-1 | owner, manager, sale, warehouse, accountant, affiliate_manager | Xem danh sách, chi tiết phiếu trả hàng, đổi hàng |
| `order.discount.approve` | none | M2 | owner, manager | Duyệt đơn giảm tay vượt ngưỡng; tự lên đơn giảm vượt ngưỡng không phải chờ |
| `order.return` | none | M2 | owner, manager, sale | Tạo phiếu trả hàng, đổi hàng (M3 dùng lại); đổi hàng cần thêm `order.create` ở kho của đơn gốc, giảm dòng ở đơn thay thế cần thêm `order.discount` |
| `order.return.receive` | none | M2 | owner, manager, warehouse | Nhận hàng trả về kho, ghi tình trạng từng dòng (M3 dùng lại) |
| `order.duplicates.resolve` | none | M2 | owner, manager | Xử lý cặp đơn có thể trùng; hủy đơn đã gửi hãng cần thêm `fulfillment.cancel` ở kho của đơn (PQ-1) |
| `order.settings.manage` | toàn shop | M2 | owner, manager | Cài đặt đơn của shop (ngưỡng duyệt giảm giá…); ngưỡng nhóm khách (Task 573) |
| `promotion.read` | none | M2 | owner, manager, sale, accountant | Xem mã giảm giá, đợt mã (M5 dùng lại) |
| `promotion.manage` | toàn shop | M2 | owner, manager | Tạo, sửa, ngừng mã giảm giá và đợt mã |
| `fulfillment.carrier_accounts.read` | none | M3 | owner, manager, warehouse | Xem kết nối hãng vận chuyển (tài khoản hãng, trạng thái kết nối; không bao giờ thấy khóa API) |
| `fulfillment.carrier_accounts.manage` | toàn shop | M3 | owner, manager | Thêm, sửa, tắt tài khoản hãng, nhập khóa API, kiểm kết nối, địa chỉ lấy hàng của kho, đồng bộ địa giới |
| `fulfillment.settings.manage` | toàn shop | M3 | owner, manager | Cài đặt vận chuyển của shop (ngưỡng đơn kẹt, chu kỳ tra, hạn gọi lại, mức khách hay hoàn…); xem, thêm, sửa, xóa dòng của bảng phí ship báo khách (CD-2; hỏi phí gợi ý lúc lên đơn dùng `order.create`) |
| `fulfillment.auto_dispatch.manage` | toàn shop | M3 (Task 580) | owner, manager | Cài đặt tự gửi hãng (bật/tắt toàn shop, theo hãng, theo kênh; giữ đơn, khung giờ, ngưỡng luật, thẻ chặn/ưu tiên) và xem nhật ký đổi cài đặt |
| `fulfillment.auto_dispatch.go_live` | toàn shop | M3 (Task 580) | owner | Chuyển tự gửi từ chạy thử bóng sang gửi thật (chỉ Chủ; Quản lý vẫn tắt, bật chạy bóng, sửa ngưỡng) |
| `fulfillment.quote` | theo đích: warehouse | M3 | owner, manager, sale, warehouse | So phí các hãng cho đơn giao từ kho được giao |
| `fulfillment.cancel` | theo đích: warehouse | M3 | owner, manager, sale, warehouse | Hủy vận đơn ở hãng, đổi hãng; hủy đơn đã gửi hãng (cùng `order.cancel`, kiểm ở kho của đơn, PQ-1) |
| `fulfillment.print` | theo đích: warehouse | M3 | owner, manager, warehouse | In tem theo lô, phiếu nhặt hàng của kho được giao |
| `fulfillment.pack` | theo đích: warehouse | M3 | owner, manager, warehouse | Đánh dấu đơn đã đóng gói |
| `fulfillment.manual_status` | theo đích: warehouse | M3 | owner, manager, warehouse | Cập nhật tay trạng thái vận đơn (hãng tự giao, nhập mã tay) |
| `fulfillment.correct` | none | M3 | owner, manager | Sửa sai vận đơn (đảo "Thành công"), giao một phần, xử lý vận đơn "Cần xem" |
| `fulfillment.callbacks.work` | none | M3 | owner, manager, sale | Làm danh sách gọi lại khách giao thất bại: ghi kết quả, nhận việc |
| `inventory.aged.read` | theo đích: warehouse | M3 | owner, manager, warehouse | Xem hàng giữ quá hạn của kho được giao |
| `cash.cod.read` | none | M3 | owner, manager, accountant | Xem tiền COD theo vận đơn, bảng kê, lệch đối soát, quá hạn, khoản phải hoàn |
| `cash.statements.import` | none | M3 | owner, accountant | Nhập bảng kê COD của hãng |
| `cash.statements.confirm` | none | M3 | owner, accountant | Chốt bảng kê COD (ghi tiền về sổ) |
| `cash.adjust` | none | M3 | owner, accountant | Điều chỉnh sổ COD có xem trước và lý do |
| `cash.payments.record` | none | M3 | owner, manager, sale, accountant | Ghi phiếu thu, cọc, chuyển khoản trên đơn |
| `cash.refunds.record` | none | M3 | owner, accountant | Ghi phiếu chi trả khoản hoàn tiền cho khách |
| `cash.refunds.waive` | none | M3 | owner | Đóng khoản hoàn "không hoàn" kèm lý do (khách đồng ý mất cọc) |
| `identity.service_keys.manage` | toàn shop | M5 | owner | Tạo, xem, thu hồi khóa dịch vụ của website (khóa hiện một lần) |
| `order.web_intake.manage` | toàn shop | M5 | owner, manager | Tạm dừng (kèm lý do), mở lại nhận đơn web; xem trạng thái dùng `order.read` |
| `order.requests.read` | none | M5 | owner, manager, sale | Xem yêu cầu về đơn của khách (hủy, đổi, trả, câu hỏi), ảnh kèm (link có hạn); nhận báo hiệu yêu cầu mới |
| `order.requests.manage` | none | M5 | owner, manager, sale | Trả lời khách, ghi chú nội bộ, đổi trạng thái yêu cầu về đơn |
| `promotion.birthday.manage` | toàn shop | M5 | owner, manager | Cài đặt quà sinh nhật, Tạo mã ngay, đánh dấu Đã nhắn, xuất danh sách khách sinh nhật (xem dùng `promotion.read`) |
| `promotion.flash.read` | none | M5 | owner, manager | Xem đợt flash sale và món của đợt (Task 199) |
| `promotion.flash.manage` | toàn shop | M5 | owner, manager | Tạo, sửa đợt flash sale nháp; thêm, sửa, bỏ món (giá flash, số suất, giới hạn mỗi khách, phút giữ) (Task 199) |
| `content.read` | toàn shop | M5 | owner, manager | Xem banner trang chủ website, trạng thái hiện/ẩn, xem trước (Task 453) |
| `content.manage` | toàn shop | M5 | owner, manager | Sửa, sắp xếp, bật/tắt banner trang chủ website; tải ảnh banner dùng thêm `files.upload` (Task 453) |
| `customer.feedback.read` | toàn shop | M5 | owner, manager | Xem góp ý của khách (cả nội dung, liên lạc) và khối góp ý trong hồ sơ khách (Task 455) |
| `customer.feedback.manage` | toàn shop | M5 | owner, manager | Đổi trạng thái góp ý (mới, đã xem, đã trả lời), ghi chú nội bộ (Task 455) |
| `channel.manage` | toàn shop | M4 | owner, manager | Kết nối, ngắt kết nối Page, đổi chế độ gửi (chỉ xem / gửi thật), bật trả lời "nhân viên", kiểm sức khỏe kênh (Task 143) |
| `conversation.reply` | theo đích: page | M4 | owner, manager, sale | Trả lời tin, comment, nhắn riêng, ẩn comment, ghi chú, nhãn, nhận hội thoại, nhắc việc, ghi cuộc gọi trên Page được giao |
| `conversation.assign` | theo đích: page | M4 | owner, manager | Giao hội thoại cho nhân viên khác trên Page được giao |
| `conversation.settings` | theo đích: page | M4 | owner, manager | Cài đặt hộp chat của Page: nhãn, mẫu trả lời, quy tắc tự động, khung giờ live, xoay vòng |
| `live.operate` | theo đích: page | M4 | owner, manager, sale | Theo dõi, kết thúc phiên Live; chốt đơn từ comment Live, nhắc khách thiếu địa chỉ (cần thêm `order.create`) |
| `report.sales.read` | theo đích: page | M6 | owner, manager, sale, accountant | Khóa kèm của báo cáo bán hàng, quyết định xem được đơn của Page nào: danh sách chọn bộ lọc, lần chạy nền của mình; từng báo cáo cần thêm khóa riêng bên dưới (PQ-1). Đơn không gắn Page chỉ người gán toàn shop thấy (Task 225) |
| `report.revenue.read` | none | Phân quyền PQ-1 | owner, manager, sale, accountant | Báo cáo doanh thu: tổng quan, đơn, hãng, giảm giá (cùng `report.sales.read`) |
| `report.order_status.read` | none | Phân quyền PQ-1 | owner, manager, sale, accountant | Báo cáo Trạng thái đơn hàng (cùng `report.sales.read`) |
| `report.source.read` | none | Phân quyền PQ-1 | owner, manager, sale, accountant | Phần nguồn của báo cáo Kênh bán và nguồn (cùng `report.sales.read`; kiểm trong handler) |
| `report.channel.read` | none | Phân quyền PQ-1 | owner, manager, sale, accountant | Phần kênh của báo cáo Kênh bán và nguồn (cùng `report.sales.read`; kiểm trong handler) |
| `report.best_sellers.read` | none | Phân quyền PQ-1 | owner, manager, sale, accountant | Báo cáo sản phẩm bán chạy (cùng `report.sales.read`) |
| `report.inventory.read` | theo đích: warehouse | M6 | owner, manager, warehouse | Xem báo cáo tồn hôm nay, tồn ngày đã qua, xuất nhập tồn của kho được giao (Task 225) |
| `report.export` | toàn shop | M6 | owner, manager, accountant | Xuất báo cáo bán hàng, tồn kho, danh sách sản phẩm ra Excel, tải tệp của mình (Task 225) |
| `report.exports.manage` | toàn shop | M6 | owner, manager | Xem, tải lần chạy và tệp xuất của mọi nhân viên, chỉ ở họ báo cáo mà người đó đọc được toàn shop: bán hàng cần `report.sales.read` toàn shop, tồn cần `report.inventory.read` toàn shop, khách cần `customer.export` (Task 225; review độc lập M6, Task 244) |
| `customer.export` | toàn shop | M6 | owner, manager | Xuất danh sách khách ra Excel (có SĐT; mỗi lần tạo, tải ghi nhật ký; tệp giữ 24 giờ) (Task 225) |
| `catalog.launch.publish` | none | M7 | owner, manager | Hiện hàng loạt sản phẩm nháp đủ điều kiện lên kệ, ẩn lại sản phẩm đang bán (đêm mở; Task 260, 261) |
| `inventory.stocktake.opening` | theo đích: warehouse | M7 | owner, manager, warehouse | Tạo, đăng, kiểm lại phiên kiểm kho mở sổ của kho trống được giao (đếm thêm dùng `inventory.stocktake`; Task 260, 262) |
| `inventory.legacy_return.create` | theo đích: warehouse | M7 | owner, manager, warehouse | Nhập hàng hoàn của đơn cũ (trước CRM) vào kho được giao bằng phiếu nhập có mã tham chiếu duy nhất, xem danh sách (Task 260, 264) |
| `fulfillment.unmatched.read` | none | M7 | owner, manager, accountant | Xem sự kiện hãng của vận đơn ngoài hệ thống (mã vận đơn, hãng, số lần; không dữ liệu khách; Task 260, 265) |
| `conversation.t2.read` | theo đích: page | M7 | owner, manager, sale | Xem báo cáo đối chiếu tin khi chạy chỉ xem (T2) của Page được giao (Task 260, 266) |
| `channel.golive` | theo đích: page | M7 | owner, manager | Mở gửi Page cùng lúc bật tự động, trả Page về chỉ xem (Task 260, 267) |
| `order.fallback.import` | none | M7 | owner, manager | Tải mẫu bảng tính đơn dự phòng, nhập lại đơn ghi tay khi CRM gặp sự cố (Task 260, 268). Ngoại lệ của `order.discount`: đơn nhập từ bảng tính nhận giảm dòng mà không cần khóa đó (PQ-1); giá bán vẫn theo giá niêm yết |
| `reporting.launch.read` | none | M7 | owner, manager, accountant | Xem báo cáo sẵn sàng dữ liệu, lượt chạy đêm mở, theo dõi 14 ngày sau mở bán (Task 260, 269–271) |
| `reporting.launch.run` | toàn shop | M7 | owner, manager | Bắt đầu, kết thúc các bước của đêm mở, đánh giá mốc đi/dừng (Task 260, 270) |
| `reporting.launch.decide` | toàn shop | M7 | owner | Tạo lượt chạy đêm mở, quyết đi/dừng, mở bán, đóng theo dõi; chỉ người quyết của lượt chạy (Q25; Task 260, 270, 271) |
| `affiliate.read` | none | CTV | owner, manager, accountant, affiliate_manager | Xem CTV, hoa hồng, kỳ chi, báo cáo CTV (không thấy SĐT, số tài khoản) |
| `affiliate.manage` | none | CTV | owner, manager, affiliate_manager | Tạo, sửa, xác thực, duyệt, tạm dừng, đóng CTV; đổi mã; nhập hồ sơ nhận tiền |
| `affiliate.attribution.manage` | none | CTV | owner, manager, affiliate_manager | Xử lý đơn tạm giữ; gắn, đổi CTV của đơn chưa giao |
| `affiliate.attribution.override` | toàn shop | CTV | owner | Đổi CTV của đơn đã giao, hủy hay hoàn |
| `affiliate.rules.manage` | toàn shop | CTV | owner, manager, affiliate_manager | Soạn quy tắc hoa hồng (nháp) |
| `affiliate.rules.approve` | toàn shop | CTV | owner | Duyệt, ngừng quy tắc hoa hồng |
| `affiliate.adjust` | toàn shop | CTV | owner | Ghi bút toán điều chỉnh hoa hồng có lý do |
| `affiliate.payout.prepare` | toàn shop | CTV | owner, manager, affiliate_manager | Lập, làm mới, hủy kỳ chi |
| `affiliate.payout.approve` | toàn shop | CTV | owner, accountant | Duyệt kỳ chi, xuất bảng chuyển khoản, ghi đã trả hay lỗi, duyệt hồ sơ nhận tiền |
| `affiliate.payout_profile.read` | toàn shop | CTV | owner, accountant | Xem số định danh, số tài khoản đầy đủ (mỗi lần ghi nhật ký) |
| `affiliate.settings.manage` | toàn shop | CTV | owner | Cài đặt chương trình, điều khoản, xác nhận thuế, mở khóa kỳ chi, xóa CTV (gắn cờ, giữ dữ liệu) |
| `shop.settings.manage` | toàn shop | Cài đặt CD-1 | owner, manager | Cài đặt chung: sửa thông tin shop in lên phiếu (đọc chỉ cần đăng nhập); xem, sửa địa chỉ lấy hàng của kho (PQ-2, trước là `fulfillment.settings.manage`). Migration 0817 cấp cho mọi vai trò đang có `fulfillment.settings.manage` |
| `print.templates.read` | none | Cài đặt CD-3 | owner, manager | Xem lịch sử mẫu in, so bản cũ với bản mới (đọc mẫu đang dùng chỉ cần đăng nhập). Migration 0823 cấp cho mọi vai trò đang có `fulfillment.settings.manage` |
| `print.templates.manage` | toàn shop | Cài đặt CD-3 | owner, manager | Sửa mẫu in, số bản in, quay về mẫu gốc. Migration 0823 cấp như trên |
| `catalog.detail` | none | Phân quyền PQ-2 | owner, manager, sale, warehouse, accountant, affiliate_manager | Xem chi tiết sản phẩm, phân loại của sản phẩm |
| `catalog.create` | none | Phân quyền PQ-2 | owner, manager | Thêm sản phẩm (`createProduct`) ở trạng thái Mới; tạo ở trạng thái khác cần thêm `catalog.status`, thiếu → 403, không tạo gì |
| `catalog.update` | none | Phân quyền PQ-2 | owner, manager | Sửa sản phẩm: tên, mô tả, bài viết, số đo (`updateProduct`, cùng `catalog.manage`, kiểm trong handler); mẫu mã, thứ tự, màu của ảnh, ảnh gốc, phân loại, nhãn |
| `catalog.status` | none | Phân quyền PQ-2 | owner, manager | Đổi trạng thái sản phẩm (`updateProduct`, cùng `catalog.manage`, kiểm trong handler): chỉ tính khi trạng thái khác bản đang lưu. Tạo sản phẩm ở trạng thái khác Mới (`createProduct`, cùng `catalog.create`) |
| `catalog.delete` | none | Phân quyền PQ-2 | owner, manager | Xóa, khôi phục sản phẩm; xem danh sách sản phẩm đã xóa |
| `catalog.image.upload` | none | Phân quyền PQ-2 | owner, manager | Gắn ảnh vào sản phẩm (tải tệp lên cần `files.upload`) |
| `catalog.image.delete` | none | Phân quyền PQ-2 | owner, manager | Xóa, khôi phục ảnh sản phẩm |
| `catalog.attribute.manage` | none | Phân quyền PQ-2 | owner, manager | Thêm, sửa, xóa thuộc tính |
| `catalog.attribute_value.manage` | none | Phân quyền PQ-2 | owner, manager | Thêm, sửa, xóa giá trị thuộc tính |
| `catalog.category.manage` | none | Phân quyền PQ-2 | owner, manager | Thêm, sửa, lưu trữ danh mục sản phẩm |
| `inventory.balance.read` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, sale, warehouse, accountant | Xem sản phẩm tồn kho, đếm tồn |
| `inventory.documents.read` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, sale, warehouse, accountant | Xem danh sách phiếu kho và danh sách gộp xuất nhập kho |
| `inventory.documents.detail` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, sale, warehouse, accountant | Xem chi tiết phiếu kho và một phiếu của danh sách gộp |
| `inventory.stocktake.read` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, sale, warehouse, accountant | Xem danh sách, chi tiết phiếu kiểm kho |
| `inventory.move_lines.read` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, sale, warehouse, accountant | Xem danh sách sản phẩm xuất nhập kho |
| `inventory.receipt.create` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, warehouse | Phiếu nhập của nhà cung cấp: tạo, ghi dòng, hủy nháp (cùng `inventory.documents.create`), ghi sổ (cùng `inventory.documents.post`); kiểm trong handler theo phiếu đang lưu |
| `inventory.supplier_return.create` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, warehouse | Phiếu trả hàng nhà cung cấp (phiếu xuất có đối tác nhà cung cấp): như trên |
| `inventory.documents.update` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, warehouse | Sửa phiếu nhập, xuất đã ghi sổ không phải của nhà cung cấp (cùng `inventory.documents.post`; kiểm trong transaction theo phiếu đang lưu) |
| `inventory.supplier_documents.update` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, warehouse | Sửa phiếu nhập, phiếu trả nhà cung cấp đã ghi sổ (như trên); đổi đối tác giữa nhà cung cấp và khác cần cả hai khóa sửa; đổi thành phiếu nhà cung cấp cần thêm `inventory.receipt.create` hay `inventory.supplier_return.create` |
| `inventory.documents.note` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, warehouse | Đổi ghi chú của phiếu đã ghi sổ (cùng khóa sửa phiếu) |
| `inventory.documents.delete` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, warehouse | Xóa phiếu nhập, xuất đã ghi sổ |
| `inventory.move_lines.update` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, warehouse | Sửa phiếu đã ghi sổ mà đổi số lượng, giá hay thêm dòng (cùng khóa sửa phiếu) |
| `inventory.move_lines.delete` | theo đích: warehouse | Phân quyền PQ-2 | owner, manager, warehouse | Sửa phiếu đã ghi sổ mà bỏ dòng (cùng khóa sửa phiếu) |
| `order.source.manage` | toàn shop | Phân quyền PQ-2 | owner, manager | Thêm, sửa nguồn đơn (đọc chỉ cần đăng nhập) |
| `web.catalog.read` | none | M5 | | Khóa dịch vụ: đọc sản phẩm, giá, tồn cho website |
| `web.orders.create` | none | M5 | | Khóa dịch vụ: tạo đơn web |
| `web.orders.read` | none | M5 | | Khóa dịch vụ: tra đơn kênh web theo mã đơn web |
| `web.orders.cancel` | none | M5 | | Khóa dịch vụ: khách tự hủy đơn web |
| `web.requests.write` | none | M5 | | Khóa dịch vụ: gửi yêu cầu về đơn (đổi, trả, câu hỏi) |
| `web.coupons.issue` | none | M5 | | Khóa dịch vụ: phát mã giảm giá của website; đọc quà sinh nhật cần gửi (outbox); báo quà sinh nhật gửi lỗi (`webBirthdayGiftFailed`: lỗi 1, 2 rời outbox 6 giờ, lần 3 thôi tự gửi; Task 491) |
| `web.birthdays.write` | none | M5 | | Khóa dịch vụ: gửi đăng ký sinh nhật, dừng nhận tin sinh nhật của khách; nhập hồ sơ sinh nhật cũ của website giữ mã dừng, lúc đăng ký, cờ đơn cũ `legacyDelivered` (`webImportBirthdays`; Task 491) |
| `web.feedback.write` | none | M5 | | Khóa dịch vụ: gửi góp ý của khách từ form /gop-y (Task 455) |
| `web.shipping.quote` | none | M5 | | Khóa dịch vụ: báo phí ship cho giỏ hàng |
| `web.flash.buy` | none | M5 | | Khóa dịch vụ: bấm mua flash sale |
| `web.catalog.preview` | none | M7 | | Khóa dịch vụ của website thử: đọc thêm sản phẩm nháp kèm `preview: true` (xem trước trước đêm mở; Task 260, 261) |
| `web.affiliate.track` | none | CTV | | Khóa dịch vụ: đọc cấu hình chương trình CTV, tra mã giới thiệu, ghi lượt bấm link |
| `web.affiliate.portal` | none | CTV | | Khóa dịch vụ: đăng ký CTV và trang CTV của tài khoản người mua (`X-Web-Account-Id`) |
