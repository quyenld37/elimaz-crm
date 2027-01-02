# Bảng quyền của CRM

Bảng chuẩn duy nhất của mọi khóa quyền (kế hoạch M1, A9). Mã: `identity.Permissions` (loại phạm vi) và
`identity.DefaultRoles` (nhóm mẫu nhận, sinh từ cột tích sẵn của `functions.tsv`) trong `internal/modules/identity`. Test
`TestPermissionsDoc_MatchesCode` đòi bảng này và mã khớp nhau từng dòng.

Luật cho mốc sau: chỉ **thêm** dòng (và thêm quyền vào `Permissions`; thêm dòng cho nó ở `functions.tsv` hay `ownerOnly`);
không khai lại quyền đã có, không đổi loại phạm vi của quyền đã có (ngoại lệ đã duyệt: Task 315 lượt 2 chuyển sáu quyền
quản trị sang `toàn shop`). Quyền mới ghi chính sách áp cho cả shop (cài đặt shop, giá chung, mã giảm giá, phí ship, kết
nối kênh…) hay quản trị nhân viên, vai trò, nền tảng là loại `toàn shop`.

- **Mỗi người một nhóm** (PQ-3, ADR-50): một nhóm, một danh sách kho (trống là toàn shop), và quyền riêng nếu có (thay
  cho quyền của nhóm). Quyền hiệu lực tính ở một chỗ, view `identity.staff_permissions_v`. Mục "Nhóm quyền" ở dưới.
- **Danh sách kho** chỉ thu hẹp quyền loại `theo đích: warehouse` và kho được lên đơn (`order.create`). Quyền loại `none`,
  `toàn shop` và `theo đích: page` của người có giới hạn kho vẫn đủ như người toàn shop. Riêng đơn hàng: có `order.read`
  vẫn chỉ thấy đơn của các kho được giao (mục "Giới hạn xem đơn").
- **Loại phạm vi** `none`: quyền không gắn với đích. `theo đích: <loại>`: có ở mọi đích, hay chỉ ở các đích của người đó
  (một kho, một Page). Giới hạn Page chỉ còn ở người chuyển từ mô hình cũ; xếp nhóm là về mọi Page.
- **Loại phạm vi** `toàn shop` (quyền quản trị, Task 315 lượt 2): chỉ có hiệu lực ở phạm vi `all`. Từ PQ-3 mọi nhóm đều
  cho quyền này ở `all`, nên cảnh báo `admin_needs_shop_scope` không còn gặp; `StaffMember.warnings` và `Me.warnings` còn
  trong hợp đồng, luôn rỗng.
- Quyền quản trị (loại `toàn shop`) hiện có: `identity.users.manage`, `identity.roles.manage`, `identity.view_limits.manage` (PQ-5), `platform.jobs.manage`,
  `platform.health.read`, `platform.files.manage`, `audit.read`; chính sách toàn shop của M2: `order.settings.manage`,
  `order.source.manage` (PQ-2), `promotion.manage`, `promotion.loyalty.manage` (TD-1), `invoice.settings.manage` (Hóa đơn điện tử HD-1), `invoice.product.manage` (HD-2), `invoice.read`, `invoice.draft.create`, `invoice.draft.delete` (HD-3), `invoice.issue` (HD-4), `payment.settings.manage` (Thanh toán trực tuyến TT-3); của M3: `fulfillment.carrier_accounts.manage`, `fulfillment.settings.manage`; của M5:
  `identity.service_keys.manage`, `order.web_intake.manage`, `content.read`, `content.manage`, `promotion.flash.manage`;
  của M6: `report.export`, `report.exports.manage`, `customer.export` (xuất, tệp xuất của người khác, danh sách khách:
  Q13, Q14 của kế hoạch M6); của M7: `reporting.launch.run`, `reporting.launch.decide` (đêm mở, QĐ-260-2); tự gửi hãng (Task 580):
  `fulfillment.auto_dispatch.manage`, `fulfillment.auto_dispatch.go_live`; của Cài đặt: `shop.settings.manage`,
  `print.templates.manage`; của Website: `website.manage`.
- **Quyền `web.*` chỉ khóa dịch vụ giữ** (Task 189, ADR-18): khóa của website (`ek_…`, header `Authorization`) chỉ mang
  các quyền `web.*` được cấp lúc tạo (mã: `identity.ServiceKeyPermissions`, không thuộc `identity.Permissions`); không
  nhóm nhân viên nào nhận được chúng (sửa nhóm → `unknown_permission`), và khóa không nhận quyền nào
  ngoài `web.*` (`permission_not_allowed_for_key`). Route `/api/v1/web/*` chỉ nhận khóa, route của nhân viên không nhận khóa.
- **Lên đơn giữ hàng theo phạm vi kho** (Task 411, quyết định 19/11 cho phát hiện D-02; luật mới ở ADR-50): `order.create`
  là loại `none` (vào màn Lên đơn, kiểm mã giảm giá, kiểm đơn trùng), nhưng lúc tạo đơn (`POST /api/v1/orders`) kho giữ
  hàng của đơn — `warehouseId` gửi lên, bỏ trống là kho chính — phải nằm trong danh sách kho của người tạo (trống: mọi
  kho). Ngoài danh sách, hay kho không có → 403 `forbidden`, không tạo đơn, không giữ hàng; yêu cầu không lưu theo
  `Idempotency-Key` (được cấp kho rồi gửi lại cùng khóa thì xử lý lại). Mã: `AuthUser.InWarehouse`.
- **Phiếu đổi hàng cần quyền lên đơn ở kho của đơn gốc** (Task 436, quyết định 21/11 cho phát hiện B-06 của review
  độc lập M2): phiếu đổi (`POST /api/v1/orders/{id}/returns`, `kind: exchange`) tạo một đơn thay thế giữ hàng ở kho của
  đơn gốc (không chọn kho) và có thể thẳng `confirmed`. Ngoài `order.return` của route, người tạo phải có `order.create`
  và kho đó trong danh sách kho, như luật lên đơn ở trên. Không có → 403 `forbidden`, không phiếu, không
  giữ hàng, không lưu theo `Idempotency-Key`. Không đòi thêm `order.confirm`: tạo đơn `confirmed` qua `POST
  /api/v1/orders` cũng chỉ cần `order.create`. Phiếu khách trả hàng (`customer_return`, không tạo đơn) chỉ cần
  `order.return`. Màn Đơn khóa lựa chọn "Đổi hàng" khi nhân viên không có `order.create`. Mã:
  `exchangeWarehouseAllowed` (`internal/httpapi/handlers_order_returns.go`).
- **Địa chỉ gợi ý của đơn** (Đơn hàng PR 8): `GET /api/v1/orders/{id}` cần `order.read`; trường `suggestedAddress` lấy từ
  hồ sơ khách nên chỉ trả khi có thêm `customer.detail` (từ PQ-1, trước là `customer.read`) và `order.update`.
- **Lịch sử mua của khách** (KH-3): `GET /api/v1/customers/{id}/purchases` cần cả `customer.detail` (route) và
  `order.read` (handler `ListCustomerPurchases`), vì trả dữ liệu đơn. Thiếu một trong hai → 403 `forbidden`.
- **Sổ điểm của khách** (TD-3): `GET /api/v1/customers/{id}/point-entries` cần `customer.detail`. Thiếu `order.read`, hay
  đơn ngoài giới hạn xem đơn (PQ-5): dòng vẫn hiện, không có `orderId`, `orderCode` (handler `ListCustomerPointEntries`).
- **Thẻ khách cạnh khung chat** (HC-2): `GET /api/v1/conversations/{id}/customer-card` cần `conversation.read` (route),
  nhưng SĐT, chỉ số mua và gợi ý gộp chỉ có khi có thêm `customer.read` (thiếu: không SĐT, chỉ số bằng 0), ba khối đơn
  chỉ có khi có thêm `order.read` (thiếu: danh sách rỗng) và chỉ gồm đơn trong
  giới hạn xem đơn (`ord.order_visible`, PQ-5). Mã: `CustomerCard` (`internal/modules/conversation`).
- Không cần quyền nào, chỉ cần đăng nhập và tài khoản không bị khóa (`x-authenticated`, Task 315): `GET /api/v1/me`;
  từ Cài đặt CD-1 thêm dữ liệu danh mục không nhạy cảm mà form đơn, Cài đặt chung và phiếu in đều cần:
  `GET /api/v1/admin-units` (tỉnh, xã), `GET /api/v1/old-admin-units` (địa giới cũ) và `GET /api/v1/settings/shop` (thông tin shop); từ TD-1 thêm
  `GET /api/v1/settings/loyalty` (cài đặt tích điểm, form lên đơn cần đọc); từ CD-3 thêm
  `GET /api/v1/settings/print-templates` (mẫu in đang dùng: ai in phiếu cũng cần, không có dữ liệu khách); từ PQ-1
  thêm `GET /api/v1/traffic-sources` (nguồn đơn).
- Khai `x-authenticated` nhưng handler đòi **một trong** nhiều quyền, không có quyền nào → 403 (Website WS-1):
  `GET /api/v1/websites`, `GET /api/v1/websites/{id}` (`websiteReaders`) và `GET /api/v1/web-intake` (`order.read` hoặc
  `order.web_intake.manage`).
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
- **Tên vai trò cũ** (`manager`, `sale`, `warehouse`, `accountant`, `affiliate_manager`, tự định nghĩa) trong các mục trên
  là của trước PQ-3; các vai trò đó đã lưu trữ.

## Che SĐT khách

PQ-6, khóa `customer.phone.read`. Thiếu khóa thì mọi câu trả lời của API nhân viên chỉ có `******` và 4 số cuối (số dưới 8
chữ số: `******`). Mã: `phoneGate`, `maskPhone` trong `internal/httpapi/phone_mask.go`.

- **Che theo tên trường, mặc định là che**: trường có chữ `phone`, danh tính khách loại SĐT, ô liên hệ của góp ý. Route mới
  có SĐT được che ngay; `TestPhoneMask_EveryReadRoute` đỏ tới khi route đó có dữ liệu thử.
- **Không che**: SĐT của shop, nhà cung cấp, kho, cộng tác viên (`phoneExempt`, kèm lý do); chữ khách tự gõ trong tin nhắn,
  bình luận, góp ý, ghi chú; API của website; việc nền; tệp nhãn do hãng in.
- **Chỉ che khi trả lời**: khớp khách, tìm đơn trùng, gửi hãng vẫn dùng số đủ. Kết quả lưu theo khóa chống trùng cũng là số
  đủ, che theo quyền của lần gọi lại.
- **Tệp**: danh sách khách (Excel), khách sinh nhật (CSV) che cột SĐT. Tệp Excel đủ số thì người không có khóa không tải được.
- **Tìm**: người thiếu khóa chỉ tìm được bằng đủ số hoặc đúng 4 số cuối; phần khác → 422 `query_too_short`.
- **Ghi**: SĐT có dấu `*` → 422 `phone_masked`, với mọi người. Không gửi `phone` khi sửa đơn, sửa địa chỉ khách là giữ số cũ;
  khi tạo đơn, máy chủ lấy số từ đơn được chỉ rồi tới khách (`order.PhoneSource`).
- **Lúc đưa lên**: migration 0850 cấp khóa cho người đang có quyền riêng và vai trò tự định nghĩa. Từ
  01/01/2027 (chủ shop: phân quyền đầy đủ, đừng khắt khe) các nhóm bán hàng, chăm sóc, kho và quản lý có sẵn khóa này; Nhập
  liệu, Đối soát viên, Kế toán, Thu mua, Nhà cung cấp vẫn thấy số đã che.

## Nhóm quyền

ADR-50; màn "Phân quyền" và "Nhân viên" của bàn điều khiển.

- **16 nhóm cố định**: `owner` Chủ, 14 nhóm có cột ở bảng tích (`data_entry` Nhập liệu, `controller` Kiểm soát viên,
  `reconciler` Đối soát viên, `accounting` Kế toán, `store_manager` Cửa hàng trưởng, `cashier` Nhân viên thu ngân, `cs_lead`
  Trưởng nhóm CSKH, `cs` Chăm sóc khách hàng, `purchaser` Nhân viên thu mua, `sales` Nhân viên bán hàng, `stock_keeper`
  Thủ kho, `stock_staff` Nhân viên kho, `director` Giám đốc, `vendor` Nhà cung cấp) và `shipper` Nhân viên vận chuyển.
  Tạo, lưu trữ nhóm qua API → 422 `roles_fixed`.
- **Bảng tích** (`identity.SetRoleFunction`, quyền `identity.roles.manage`): đổi từng dòng của một nhóm có cột. Người sửa
  phải có ở phạm vi toàn shop mọi quyền được **thêm** vào nhóm (`grant_exceeds_actor`), nên không ai tự nâng quyền bằng cách
  sửa nhóm mình đang ở; bỏ tích thì không đòi. Người bị giới hạn kho không thêm được `order.create`. Dòng tiêu đề, đang khóa
  hay đang chờ → `function_locked`. Nhóm `owner` không sửa được (`owner_role_locked`), luôn đủ mọi quyền. Có hiệu lực ngay ở
  lần gọi kế tiếp của mọi người trong nhóm, trừ người có quyền riêng. API cũ `updateRole` (gửi cả danh sách khóa) đòi người
  sửa có cả quyền gỡ ra; quyền lạ → `unknown_permission`.
- **Khởi tạo mặc định** (`identity.ResetRoles`): 14 nhóm có cột về ô tích mẫu và lại nhận quyền mới khi đồng bộ; quyền riêng
  giữ nguyên. Phần thêm theo luật của bảng tích.
- **Quyền riêng** (`identity.SetOwnPermissions`, `ClearOwnPermissions`, quyền `identity.roles.manage`): thay hẳn quyền nhóm
  bằng đúng các dòng đã tích; rỗng là không quyền nào. Phần thêm phải nằm trong quyền và kho của người đặt. Không đặt cho
  chính mình (`cannot_modify_self`) hay tài khoản chủ (`owner_role_locked`). Khóa cũ không dòng nào thể hiện hiện ở
  `extraKeys` và mất khi lưu lại.
- **Giới hạn xem đơn** (PQ-5, `identity.OrderViewOf`, cài đặt `identity.view_limits`): chồng lên `order.read` và mọi quyền
  chạm đơn. Chủ không bao giờ bị giới hạn. Danh sách, số đếm chỉ tính đơn trong phạm vi; API theo mã đơn, vận đơn, phiếu trả
  ngoài phạm vi → 403 `forbidden`. Người được giao kho chỉ thấy đơn của kho đó, kể cả khi mọi công tắc tắt. Route nào áp,
  route nào không: bảng `orderRoutes`, `orderExempt` ở `internal/httpapi/order_view.go`.
- **Đồng bộ nhóm mẫu**: mỗi lần `migrate` xong (`identity.SyncDefaultRoles`), shop chưa có nhóm nhận đủ; quyền mới của bảng
  này vào các nhóm chưa sửa; nhóm đã sửa (`customized`) không đổi, trừ `owner` luôn đủ.
- **Xếp nhóm cho một người** (`PUT /api/v1/identity/staff/{id}/access`, quyền `identity.users.manage`): người xếp phải có mọi
  quyền mà người kia có thêm hay mất đi, và không được nới kho ra ngoài kho của mình (`grant_exceeds_actor`). Xếp nhóm bỏ
  quyền riêng. Không ai sửa quyền hay khóa chính mình (`cannot_modify_self`). Không gán nhóm `owner`, không đổi nhóm của
  Chủ (`owner_role_locked`).
- **Tài khoản chủ**: không ai khóa, đổi nhóm, đổi kho hay đặt quyền riêng được qua API, kể cả Chủ khác
  (`owner_role_locked`). Tài khoản chủ đã bị khóa từ trước thì Chủ khác mở được. Không API nào đặt một người thành Chủ: chỉ
  lệnh seed (`crm seed-dev`, seed-staging, chạy bằng chủ bảng) làm. Lớp chặn cuối: thao tác kết thúc mà shop không còn Chủ
  hoạt động thì bị lùi (`last_owner`, PQ07).
- **Người chuyển từ mô hình nhiều vai trò** (`identity.ConvertAccess`, chạy sau `migrate`): xem bảng ở ADR-50. Không ai được
  thêm quyền; người có các vai trò khác phạm vi nhau về không quyền nào, mã người dùng ghi ở log để xếp lại.
- Sửa nhóm, xếp người mang `version` (`version_conflict`); mỗi lần ghi có một dòng audit `identity.role.*`,
  `identity.user.access`, `identity.user.permissions` với nhóm, kho, Page và quyền riêng trước và sau (chỉ khóa quyền và mã);
  bảng tích và quyền riêng ghi thêm dòng nào vừa bật, vừa tắt.

| Khóa | Loại phạm vi | Mốc đặt ra | Nhóm mẫu nhận | Việc |
|---|---|---|---|---|
| `realtime.subscribe` | none | M0 | owner, data_entry, controller, reconciler, accounting, store_manager, cashier, cs_lead, cs, purchaser, sales, stock_keeper, stock_staff, director, vendor, shipper | Mở luồng tin báo thời gian thực |
| `audit.read` | toàn shop | M0 | owner | Xem nhật ký thao tác |
| `platform.jobs.manage` | toàn shop | M0 | owner | Xem, chạy lại, bỏ việc nền lỗi |
| `platform.health.read` | toàn shop | M0 | owner | Xem tình trạng hệ thống |
| `identity.users.manage` | toàn shop | M0 | owner | Quản lý nhân viên: tạo, gán vai trò, khóa, mở |
| `conversation.read` | theo đích: page | M0 | owner, store_manager, cs_lead, cs, sales, director | Đọc hội thoại của Page được giao (Bán hàng nhận từ M4) |
| `catalog.read` | none | M1 | owner, controller, reconciler, accounting, store_manager, cashier, cs_lead, cs, purchaser, sales, stock_keeper, stock_staff, director, vendor | Xem danh sách sản phẩm, giá bán, danh mục, thuộc tính, nhãn (giá nhập, giá vốn cần `catalog.cost.read`) |
| `catalog.manage` | none | M1 | owner, controller, reconciler, accounting, store_manager, stock_keeper, stock_staff, director | Khóa kèm của việc sửa sản phẩm (`updateProduct`): không tự cho sửa gì, handler đòi thêm `catalog.update`, `catalog.status` theo trường đổi (PQ-2) |
| `catalog.import` | none | M1 | owner | Nhập sản phẩm bằng tệp Excel: bao gồm tạo, sửa và đổi trạng thái mẫu (cột Trạng thái), không đòi `catalog.create`, `catalog.update`, `catalog.status`; muốn mở cho nhân viên thì phải kiểm thêm `catalog.status` trước (PQ-2). Tải tệp lên và áp bản nhập cần thêm `catalog.cost.read` vì tệp ghi, xóa được giá nhập |
| `catalog.cost.read` | none | Sản phẩm SP-2 | owner, purchaser, stock_keeper, director | Xem giá nhập, giá vốn của sản phẩm; gõ, sửa, bỏ giá nhập (cùng `catalog.create` hay `catalog.update`). Thiếu quyền: API sản phẩm không trả `costPrice`, `avgCost`; tổng tồn (`getInventoryStockTotals`) không trả `costValue`, `missingCost`, `missingCostRows`; báo cáo tồn (`getInventoryStock`, cả kết quả chạy nền người khác mở) không trả `costValue`; gửi `costPrice` → 403, không ghi gì; ghi sổ phiếu nhập kèm `updateImportPrice` → 403; Tổng quan không trả `profit`, `missingCost` (doanh số trừ lợi nhuận ra giá vốn) (KHO-2) |
| `order.create` | none | M1 | owner, controller, reconciler, store_manager, cashier, cs_lead, cs, sales, stock_keeper, stock_staff, director | Tạo đơn; kèm lưu địa chỉ giao vào hồ sơ khách chưa có địa chỉ nào (không cần `customer.write`, chủ shop 28/12/2026) |
| `order.read` | none | M1 | owner, controller, reconciler, accounting, store_manager, cashier, cs_lead, cs, sales, stock_keeper, stock_staff, director | Xem đơn (Kho nhận từ M2) |
| `files.upload` | none | M1 | owner, controller, accounting, store_manager, cs_lead, cs, sales, stock_keeper, stock_staff, director | Tải ảnh, tệp lên kho tệp (Kế toán nhận từ DS-3, 30/12/2026: tải bảng kê COD; Bán hàng nhận từ M4: gửi ảnh cho khách) |
| `platform.files.manage` | toàn shop | M1 | owner | Quản trị kho tệp (khôi phục, tình trạng bản sao) |
| `inventory.suppliers.manage` | none | M1 | owner | Quản lý danh bạ nhà cung cấp |
| `identity.roles.manage` | toàn shop | M1 | owner | Phân quyền: bảng tích của nhóm, quyền riêng từng người (PQ-4) |
| `identity.view_limits.manage` | toàn shop | M7 | owner | Phân quyền xem dữ liệu: giới hạn xem đơn (PQ-5) |
| `inventory.read` | theo đích: warehouse | M1 | owner, controller, reconciler, accounting, store_manager, cashier, cs_lead, cs, purchaser, sales, stock_keeper, stock_staff, director | Khóa kèm của các màn kho: xem kho, nhà cung cấp, sổ kho, kiểm kho mở sổ của kho được giao; từng danh sách cần khóa riêng bên dưới (PQ-2). Thiếu quyền: API sản phẩm không trả nhà cung cấp; gửi `supplierId` → 403, không ghi gì |
| `inventory.documents.create` | theo đích: warehouse | M1 | owner, controller, store_manager, purchaser, stock_keeper, stock_staff, director | Soạn, hủy nháp phiếu nhập, xuất, hàng lỗi; phiếu của nhà cung cấp cần thêm `inventory.receipt.create` hay `inventory.supplier_return.create` (PQ-2) |
| `inventory.documents.post` | theo đích: warehouse | M1 | owner, controller, store_manager, purchaser, stock_keeper, stock_staff, director | Ghi sổ phiếu kho (lưu phiếu nhập, xuất cần cả `inventory.documents.create`; Kho nhận từ KHO-1); khóa kèm của việc sửa phiếu đã ghi sổ (KHO-5), cần thêm khóa sửa theo loại phiếu; xóa phiếu dùng `inventory.documents.delete` (PQ-2). Phiếu điều chỉnh còn cần `inventory.stocktake.apply` |
| `inventory.stocktake` | theo đích: warehouse | M1 | owner, controller, reconciler, store_manager, cs_lead, stock_keeper, stock_staff, director | Đếm kiểm kho |
| `inventory.stocktake.apply` | theo đích: warehouse | M1 | owner, controller, store_manager, cs_lead, stock_keeper, stock_staff, director | Áp chênh lệch kiểm kho vào sổ; soạn, ghi dòng, ghi sổ phiếu điều chỉnh (cùng quyền của phiếu kho) |
| `fulfillment.read` | theo đích: warehouse | M1 | owner, controller, reconciler, accounting, store_manager, cashier, cs_lead, cs, sales, stock_keeper, stock_staff, director | Xem vận đơn của kho được giao |
| `fulfillment.ship` | theo đích: warehouse | M1 | owner, controller, store_manager, cs_lead, cs, sales, stock_keeper, stock_staff, director | Tạo, gửi vận đơn từ kho được giao |
| `customer.read` | none | M2 | owner, controller, store_manager, cashier, cs_lead, cs, sales, director | Xem, tìm danh sách khách (hồ sơ cần `customer.detail`) |
| `customer.write` | none | M2 | owner, controller, store_manager, cashier, cs_lead, cs, sales, director | Sửa hồ sơ khách, danh tính, địa chỉ, ghi chú, gắn nhãn; lưu tài khoản ngân hàng nhận tiền hoàn của khách (không xem được số đầy đủ) |
| `customer.detail` | none | Phân quyền PQ-1 | owner, controller, store_manager, cashier, cs_lead, cs, sales, director | Xem hồ sơ khách, dòng thời gian, thống kê giao hàng, sổ điểm, tài khoản nhận tiền hoàn dạng che (4 số cuối); lịch sử mua cần thêm `order.read` |
| `customer.create` | none | Phân quyền PQ-1 | owner, controller, store_manager, cashier, cs_lead, cs, sales, director | Thêm khách hàng |
| `customer.delete` | none | Phân quyền PQ-1 | owner | Xóa, khôi phục khách; xem danh sách khách đã xóa |
| `customer.phone.read` | none | Phân quyền PQ-6 | owner, controller, store_manager, cashier, cs_lead, cs, sales, stock_keeper, stock_staff, director | Xem đủ SĐT khách ở mọi API, phiếu in và tệp xuất; thiếu thì chỉ thấy 4 số cuối (xem mục "Che SĐT khách") |
| `customer.care.read` | none | Chăm sóc khách | owner, store_manager, cs_lead, cs, sales, director | Xem việc cần chăm sóc, lịch sử, kịch bản, phản hồi, nhóm khách, khách chờ hàng, báo cáo; cờ và SĐT sai trong hồ sơ khách. Đơn, hội thoại của việc chỉ hiện theo giới hạn xem đơn và Page được xem |
| `customer.care.work` | none | Chăm sóc khách | owner, store_manager, cs_lead, cs, sales, director | Thêm việc, ghi kết quả liên hệ, sửa kết quả của mình trong ngày; ghi, bỏ khách chờ hàng |
| `customer.care.manage` | none | Chăm sóc khách | owner, store_manager, cs_lead, director | Bật, tắt, sửa kịch bản; số lần liên hệ mỗi tuần; danh sách phản hồi; nhóm khách |
| `customer.merge` | none | M2 | owner | Gộp hai khách, hoàn tác gộp |
| `customer.import` | none | M2 | owner | Nhập khách bằng tệp Excel |
| `customer.tags.manage` | none | M2 | owner | Tạo, sửa nhãn khách và quy tắc nhãn |
| `customer.points.adjust` | none | Tích điểm TD-1 | owner | Tặng, trừ điểm tay của khách; mặc định chỉ Chủ, cấp thêm cho ai thì tích dòng "Tặng, trừ điểm của khách" ở màn Phân quyền |
| `pos.sell` | none | Bán tại quầy Q-2 | owner, store_manager, cashier, cs_lead, director | Bán tại quầy: lập và xem hóa đơn |
| `pos.shift` | none | Bán tại quầy Q-2 | owner, store_manager, cashier, cs_lead, director | Kết ca: mở ca, chi phí, kết ca, lịch sử, Báo cáo kết ca |
| `pos.return` | none | Bán tại quầy Q-4 | owner, store_manager, cashier, cs_lead, director | Trả hàng tại quầy: lập và xem phiếu trả |
| `invoice.settings.manage` | toàn shop | Hóa đơn điện tử HD-1 | owner, accounting, director | Cài đặt hóa đơn điện tử: dòng Đơn hàng, luật khi xuất, thông tin người mua mặc định, pháp nhân và tài khoản hãng |
| `invoice.product.manage` | toàn shop | Hóa đơn điện tử HD-2 | owner, accounting, director | Tên xuất hóa đơn (thêm, sửa, bật tắt) và ghép sản phẩm với tên; danh sách sản phẩm ghép có giá bán |
| `invoice.read` | toàn shop | Hóa đơn điện tử HD-3 | owner, accounting, store_manager, director | Danh sách, số trên tab và chi tiết hóa đơn điện tử; hóa đơn của một đơn. Chỉ thấy hóa đơn của đơn mình được xem (giới hạn xem đơn); SĐT người mua che theo quyền xem SĐT |
| `invoice.draft.create` | toàn shop | Hóa đơn điện tử HD-3 | owner, accounting, director | Tạo hóa đơn nháp cho đơn đã giao, Tạo lại hóa đơn chưa gửi hãng, xem và điền thông tin xuất hóa đơn của đơn |
| `invoice.draft.delete` | toàn shop | Hóa đơn điện tử HD-3 | owner, accounting, director | Xóa hóa đơn nháp, hóa đơn cần xử lý |
| `invoice.issue` | toàn shop | Hóa đơn điện tử HD-4 | owner, accounting, director | Phát hành hóa đơn nháp tới hãng, Cập nhật thông tin (hỏi hãng trạng thái, mã cơ quan thuế). Chỉ làm được trên hóa đơn của đơn mình được xem |
| `payment.settings.manage` | toàn shop | Thanh toán trực tuyến TT-3 | owner | Cài đặt thanh toán trực tuyến: hai công tắc, hạn thanh toán, tài khoản nhận tiền và khóa của nhà cung cấp |
| `order.update` | none | M2 | owner, data_entry, controller, reconciler, store_manager, cashier, cs_lead, cs, sales, stock_keeper, stock_staff, director | Sửa đơn (kiểm phiên bản); ghi chú cần `order.note`, đổi giảm tay cần thêm `order.discount`, đổi giá bán cần thêm `order.price` |
| `order.confirm` | none | M2 | owner, controller, store_manager, cs_lead, cs, sales, director | Xác nhận đơn, chốt đơn nháp, mở lại đơn đã hủy (ADR-51) |
| `order.cancel` | none | M2 | owner, controller, store_manager, cs_lead, cs, sales, director | Hủy đơn, xử lý yêu cầu hủy, đặt trạng thái chờ khách; hủy đơn đã gửi hãng cần thêm `fulfillment.cancel` ở kho của đơn (PQ-1) |
| `order.delete` | none | Đơn hàng PR 3 | owner, director | Xóa đơn chưa gửi hãng hoặc đơn hủy không còn vận đơn (không khôi phục); xem Lịch sử sửa xóa cần `order.deleted.read` |
| `order.copy` | none | Phân quyền PQ-1 | owner, controller, store_manager, cashier, cs_lead, cs, sales, director | Sao chép đơn: `createOrder` có `copiedFromOrderId`, cùng `order.create` (kiểm trong handler) |
| `order.note` | none | Phân quyền PQ-1 | owner, controller, store_manager, cashier, cs_lead, cs, sales, stock_keeper, stock_staff, director | Thêm ghi chú đơn |
| `order.discount` | none | Phân quyền PQ-1 | owner, controller, store_manager, cs_lead, cs, sales, director | Tự sửa chiết khấu: giảm tay cho đơn, cho dòng khi tạo, sửa đơn, tạo đơn thay thế của phiếu đổi (kiểm trong handler). Thiếu quyền vẫn sửa được phần khác của đơn đang có giảm tay; mã giảm giá không tính là giảm tay |
| `order.price` | none | Phân quyền PQ-1 | owner, controller, store_manager, cs_lead, director | Sửa giá sản phẩm khi lên, sửa đơn: `unitPrice` khác giá niêm yết (đơn mới, dòng mới, đơn sao chép) hay khác giá đang lưu (dòng đang có), kiểm trong handler và module `order`. Thiếu quyền vẫn sửa được phần khác của đơn đang có giá gõ tay, kể cả khi giá niêm yết đã đổi. Đơn thay thế của phiếu đổi dùng chung chỗ kiểm; hợp đồng chưa có ô giá cho đơn này |
| `order.deleted.read` | none | Phân quyền PQ-1 | owner, controller, store_manager, cs_lead, cs, director | Xem danh sách đơn đã xóa (Lịch sử sửa xóa) |
| `order.return.read` | none | Phân quyền PQ-1 | owner, controller, reconciler, accounting, store_manager, cashier, cs_lead, cs, sales, stock_keeper, stock_staff, director | Xem danh sách, chi tiết phiếu trả hàng, đổi hàng |
| `order.discount.approve` | none | M2 | owner | Duyệt đơn giảm tay vượt ngưỡng; tự lên đơn giảm vượt ngưỡng không phải chờ |
| `order.return` | none | M2 | owner, controller, store_manager, cs_lead, cs, sales, director | Tạo phiếu trả hàng, đổi hàng (M3 dùng lại); đổi hàng cần thêm `order.create` ở kho của đơn gốc, giảm dòng ở đơn thay thế cần thêm `order.discount` |
| `order.return.receive` | none | M2 | owner, controller, store_manager, stock_keeper, stock_staff, director | Nhận hàng trả về kho, ghi tình trạng từng dòng (M3 dùng lại) |
| `order.duplicates.resolve` | none | M2 | owner, controller, store_manager, cs_lead, cs, sales, director | Xử lý cặp đơn có thể trùng, đi kèm `order.cancel` (chủ shop 02/01/2027, migration `0922`); hủy đơn đã gửi hãng cần thêm `fulfillment.cancel` ở kho của đơn (PQ-1) |
| `order.settings.manage` | toàn shop | M2 | owner, controller | Cài đặt đơn của shop (ngưỡng duyệt giảm giá…); ngưỡng nhóm khách (Task 573) |
| `promotion.read` | none | M2 | owner, controller, store_manager, cs_lead, director | Xem mã giảm giá, đợt mã (M5 dùng lại) |
| `promotion.manage` | toàn shop | M2 | owner, controller, store_manager, cs_lead, director | Tạo, sửa, ngừng mã giảm giá và đợt mã |
| `promotion.loyalty.manage` | toàn shop | Tích điểm TD-1 | owner, controller, store_manager, cs_lead, director | Cài đặt tích điểm (bật, tắt, tỷ lệ tích và tiêu); đọc cài đặt chỉ cần đăng nhập. Từ TD-2: sửa hạng khách, tính lại hạng |
| `fulfillment.carrier_accounts.read` | none | M3 | owner, controller | Xem kết nối hãng vận chuyển (tài khoản hãng, trạng thái kết nối; không bao giờ thấy khóa API) |
| `fulfillment.carrier_accounts.manage` | toàn shop | M3 | owner, controller | Thêm, sửa, tắt tài khoản hãng, nhập khóa API, kiểm kết nối, địa chỉ lấy hàng của kho, đồng bộ địa giới |
| `fulfillment.settings.manage` | toàn shop | M3 | owner, controller | Cài đặt vận chuyển của shop (ngưỡng đơn kẹt, chu kỳ tra, hạn gọi lại, mức khách hay hoàn…); xem, thêm, sửa, xóa dòng của bảng phí ship báo khách (CD-2; hỏi phí gợi ý lúc lên đơn dùng `order.create`) |
| `fulfillment.auto_dispatch.manage` | toàn shop | M3 (Task 580) | owner | Cài đặt tự gửi hãng (bật/tắt toàn shop, theo hãng, theo kênh; giữ đơn, khung giờ, ngưỡng luật, thẻ chặn/ưu tiên) và xem nhật ký đổi cài đặt |
| `fulfillment.auto_dispatch.go_live` | toàn shop | M3 (Task 580) | owner | Chuyển tự gửi từ chạy thử bóng sang gửi thật (chỉ Chủ; Quản lý vẫn tắt, bật chạy bóng, sửa ngưỡng) |
| `fulfillment.quote` | theo đích: warehouse | M3 | owner, controller, store_manager, cs_lead, cs, sales, stock_keeper, stock_staff, director | So phí các hãng cho đơn giao từ kho được giao |
| `fulfillment.cancel` | theo đích: warehouse | M3 | owner, controller, store_manager, cs_lead, cs, sales, stock_keeper, stock_staff, director | Hủy vận đơn ở hãng, đổi hãng; hủy đơn đã gửi hãng (cùng `order.cancel`, kiểm ở kho của đơn, PQ-1) |
| `fulfillment.print` | theo đích: warehouse | M3 | owner, controller, store_manager, cs_lead, cs, sales, stock_keeper, stock_staff, director | In tem theo lô, phiếu nhặt hàng của kho được giao |
| `fulfillment.pack` | theo đích: warehouse | M3 | owner, controller, store_manager, cs_lead, cs, sales, stock_keeper, stock_staff, director | Đánh dấu đơn đã đóng gói |
| `fulfillment.manual_status` | theo đích: warehouse | M3 | owner | Cập nhật tay trạng thái vận đơn (hãng tự giao, nhập mã tay) |
| `fulfillment.correct` | none | M3 | owner | Sửa sai vận đơn (đảo "Thành công"), giao một phần |
| `fulfillment.incidents.work` | none | Sự cố giao hàng | owner, store_manager, director | Xử lý sự cố giao hàng: ghi hàng mất/hỏng, kết quả hủy, đóng việc. Chỉ vận đơn của kho xem được |
| `fulfillment.callbacks.work` | none | M3 | owner, data_entry, controller, reconciler, store_manager, cashier, cs_lead, cs, sales, stock_keeper, stock_staff, director | Làm danh sách gọi lại khách giao thất bại: ghi kết quả, nhận việc |
| `inventory.aged.read` | theo đích: warehouse | M3 | owner | Xem hàng giữ quá hạn của kho được giao |
| `cash.cod.read` | none | M3 | owner, accounting, director | Xem tiền COD theo vận đơn, bảng kê, lệch đối soát, quá hạn, khoản phải hoàn (kèm ngân hàng, 4 số cuối, chủ tài khoản nhận tiền hoàn của khách) |
| `cash.statements.import` | none | M3 | owner, accounting | Nhập bảng kê COD của hãng (Kế toán nhận từ DS-3, chủ shop 30/12/2026) |
| `cash.statements.confirm` | none | M3 | owner, accounting | Chốt bảng kê COD (ghi tiền về sổ; Kế toán nhận từ DS-3, chủ shop 30/12/2026) |
| `cash.adjust` | none | M3 | owner | Điều chỉnh sổ COD có xem trước và lý do |
| `cash.payments.record` | none | M3 | owner, data_entry, controller, reconciler, store_manager, cashier, cs_lead, cs, sales, stock_keeper, stock_staff, director | Ghi phiếu thu, cọc, chuyển khoản trên đơn |
| `cash.refunds.record` | none | M3 | owner, accounting, director | Ghi phiếu chi trả khoản hoàn tiền cho khách; lưu và xem số đầy đủ tài khoản ngân hàng nhận tiền hoàn của khách của một khoản hoàn đang mở (mỗi lần xem ghi nhật ký) |
| `cash.refunds.waive` | none | M3 | owner | Đóng khoản hoàn "không hoàn" kèm lý do (khách đồng ý mất cọc) |
| `identity.service_keys.manage` | toàn shop | M5 | owner | Tạo, xem, thu hồi khóa dịch vụ của website (khóa hiện một lần) |
| `order.web_intake.manage` | toàn shop | M5 | owner, director | Tạm dừng (kèm lý do), mở lại nhận đơn web; xem trạng thái cần quyền này hoặc `order.read` |
| `order.requests.read` | none | M5 | owner, controller, reconciler, accounting, store_manager, cashier, cs_lead, cs, sales, stock_keeper, stock_staff, director | Xem yêu cầu về đơn của khách (hủy, đổi, trả, câu hỏi), ảnh kèm (link có hạn); nhận báo hiệu yêu cầu mới |
| `order.requests.manage` | none | M5 | owner, data_entry, controller, reconciler, store_manager, cashier, cs_lead, cs, sales, stock_keeper, stock_staff, director | Trả lời khách, ghi chú nội bộ, đổi trạng thái yêu cầu về đơn |
| `promotion.birthday.manage` | toàn shop | M5 | owner, controller, store_manager, cs_lead, director | Cài đặt quà sinh nhật, Tạo mã ngay, đánh dấu Đã nhắn, xuất danh sách khách sinh nhật (xem dùng `promotion.read`) |
| `promotion.flash.read` | none | M5 | owner, controller, store_manager, cs_lead, director | Xem đợt flash sale và món của đợt (Task 199) |
| `promotion.flash.manage` | toàn shop | M5 | owner, controller, store_manager, cs_lead, director | Tạo, sửa đợt flash sale nháp; thêm, sửa, bỏ món (giá flash, số suất, giới hạn mỗi khách, phút giữ) (Task 199) |
| `content.read` | toàn shop | M5 | owner, director | Xem banner trang chủ website, trạng thái hiện/ẩn, xem trước (Task 453) |
| `content.manage` | toàn shop | M5 | owner, director | Sửa, sắp xếp, bật/tắt banner trang chủ website; tải ảnh banner dùng thêm `files.upload` (Task 453) |
| `website.manage` | toàn shop | Website WS-1 | owner, director | Cài đặt của từng website (thông tin cửa hàng, liên hệ; WS-4). Có quyền này là xem được danh sách website |
| `customer.feedback.read` | toàn shop | M5 | owner | Xem góp ý của khách (cả nội dung, liên lạc) và khối góp ý trong hồ sơ khách (Task 455) |
| `customer.feedback.manage` | toàn shop | M5 | owner | Đổi trạng thái góp ý (mới, đã xem, đã trả lời), ghi chú nội bộ (Task 455) |
| `channel.manage` | toàn shop | M4 | owner, cs_lead, director | Kết nối, ngắt kết nối Page, đổi chế độ gửi (chỉ xem / gửi thật), bật trả lời "nhân viên", kiểm sức khỏe kênh (Task 143) |
| `conversation.reply` | theo đích: page | M4 | owner, store_manager, cs_lead, cs, sales, director | Trả lời tin, comment, nhắn riêng, ẩn comment, ghi chú, nhãn, nhận hội thoại, nhắc việc, ghi cuộc gọi trên Page được giao |
| `conversation.assign` | theo đích: page | M4 | owner, cs_lead, director | Giao hội thoại cho nhân viên khác trên Page được giao |
| `conversation.settings` | theo đích: page | M4 | owner, cs_lead, director | Cài đặt hộp chat của Page: nhãn, mẫu trả lời, quy tắc tự động, khung giờ live, xoay vòng |
| `live.operate` | theo đích: page | M4 | owner | Theo dõi, kết thúc phiên Live; chốt đơn từ comment Live, nhắc khách thiếu địa chỉ (cần thêm `order.create`) |
| `report.sales.read` | theo đích: page | M6 | owner, controller, reconciler, accounting, store_manager, cs_lead, cs, purchaser, stock_keeper, director | Khóa kèm của báo cáo bán hàng, quyết định xem được đơn của Page nào: danh sách chọn bộ lọc, lần chạy nền của mình; từng báo cáo cần thêm khóa riêng bên dưới (PQ-1). Đơn không gắn Page chỉ người gán toàn shop thấy (Task 225) |
| `report.revenue.read` | none | Phân quyền PQ-1 | owner, controller, reconciler, accounting, store_manager, cs_lead, cs, purchaser, director | Báo cáo doanh thu: tổng quan, đơn, hãng, giảm giá (cùng `report.sales.read`) |
| `report.order_status.read` | none | Phân quyền PQ-1 | owner, controller, reconciler, accounting, store_manager, cs_lead, cs, director | Báo cáo Trạng thái đơn hàng (cùng `report.sales.read`) |
| `report.source.read` | none | Phân quyền PQ-1 | owner, controller, store_manager, cs_lead, cs, director | Phần nguồn của báo cáo Kênh bán và nguồn (cùng `report.sales.read`; kiểm trong handler) |
| `report.channel.read` | none | Phân quyền PQ-1 | owner, controller, store_manager, cs_lead, cs, director | Phần kênh của báo cáo Kênh bán và nguồn (cùng `report.sales.read`; kiểm trong handler) |
| `report.best_sellers.read` | none | Phân quyền PQ-1 | owner, controller, reconciler, accounting, store_manager, cs_lead, purchaser, stock_keeper, director | Báo cáo sản phẩm bán chạy (cùng `report.sales.read`) |
| `report.inventory.read` | theo đích: warehouse | M6 | owner, controller, store_manager, cs_lead, stock_keeper, director | Xem báo cáo tồn hôm nay, tồn ngày đã qua, xuất nhập tồn của kho được giao (Task 225) |
| `report.export` | toàn shop | M6 | owner | Xuất báo cáo bán hàng, tồn kho, danh sách sản phẩm ra Excel, tải tệp của mình (Task 225) |
| `report.exports.manage` | toàn shop | M6 | owner | Xem, tải lần chạy và tệp xuất của mọi nhân viên, chỉ ở họ báo cáo mà người đó đọc được toàn shop: bán hàng cần `report.sales.read` toàn shop, tồn cần `report.inventory.read` toàn shop, khách cần `customer.export` (Task 225; review độc lập M6, Task 244) |
| `customer.export` | toàn shop | M6 | owner | Xuất danh sách khách ra Excel (cột SĐT đủ số khi có `customer.phone.read`, không thì 4 số cuối; mỗi lần tạo, tải ghi nhật ký; tệp giữ 24 giờ) (Task 225) |
| `catalog.launch.publish` | none | M7 | owner, controller, reconciler, store_manager, stock_keeper, stock_staff, director | Hiện hàng loạt sản phẩm nháp đủ điều kiện lên kệ, ẩn lại sản phẩm đang bán (đêm mở; Task 260, 261) |
| `inventory.stocktake.opening` | theo đích: warehouse | M7 | owner | Tạo, đăng, kiểm lại phiên kiểm kho mở sổ của kho trống được giao (đếm thêm dùng `inventory.stocktake`; Task 260, 262) |
| `inventory.legacy_return.create` | theo đích: warehouse | M7 | owner | Nhập hàng hoàn của đơn cũ (trước CRM) vào kho được giao bằng phiếu nhập có mã tham chiếu duy nhất, xem danh sách (Task 260, 264) |
| `fulfillment.unmatched.read` | none | M7 | owner | Xem sự kiện hãng của vận đơn ngoài hệ thống (mã vận đơn, hãng, số lần; không dữ liệu khách; Task 260, 265) |
| `conversation.t2.read` | theo đích: page | M7 | owner | Xem báo cáo đối chiếu tin khi chạy chỉ xem (T2) của Page được giao (Task 260, 266) |
| `channel.golive` | theo đích: page | M7 | owner | Mở gửi Page cùng lúc bật tự động, trả Page về chỉ xem (Task 260, 267) |
| `order.fallback.import` | none | M7 | owner | Tải mẫu bảng tính đơn dự phòng, nhập lại đơn ghi tay khi CRM gặp sự cố (Task 260, 268). Ngoại lệ của `order.discount`: đơn nhập từ bảng tính nhận giảm dòng mà không cần khóa đó (PQ-1); giá bán vẫn theo giá niêm yết |
| `reporting.launch.read` | none | M7 | owner | Xem báo cáo sẵn sàng dữ liệu, lượt chạy đêm mở, theo dõi 14 ngày sau mở bán (Task 260, 269–271) |
| `reporting.launch.run` | toàn shop | M7 | owner | Bắt đầu, kết thúc các bước của đêm mở, đánh giá mốc đi/dừng (Task 260, 270) |
| `reporting.launch.decide` | toàn shop | M7 | owner | Tạo lượt chạy đêm mở, quyết đi/dừng, mở bán, đóng theo dõi; chỉ người quyết của lượt chạy (Q25; Task 260, 270, 271) |
| `affiliate.read` | none | CTV | owner, accounting, store_manager, director | Xem CTV, hoa hồng, kỳ chi, báo cáo CTV (không thấy SĐT, số tài khoản) |
| `affiliate.manage` | none | CTV | owner, store_manager, director | Tạo, sửa, xác thực, duyệt, tạm dừng, đóng CTV; đổi mã; nhập hồ sơ nhận tiền |
| `affiliate.attribution.manage` | none | CTV | owner, store_manager, director | Không tính đơn tạm giữ; đề nghị gắn, đổi CTV, bỏ CTV của đơn chưa giao |
| `affiliate.attribution.override` | toàn shop | CTV | owner, store_manager, director | Đổi CTV của đơn đã giao, hủy hay hoàn |
| `affiliate.attribution.release` | toàn shop | CTV | owner | Cho tính đơn tạm giữ; duyệt, từ chối đề nghị gắn, đổi CTV của người khác |
| `affiliate.rules.manage` | toàn shop | CTV | owner, store_manager, director | Soạn quy tắc hoa hồng (nháp) |
| `affiliate.rules.approve` | toàn shop | CTV | owner, store_manager, director | Duyệt, ngừng quy tắc hoa hồng |
| `affiliate.adjust` | toàn shop | CTV | owner, store_manager, director | Ghi bút toán trừ, đề nghị cộng số dư CTV, có lý do |
| `affiliate.payout.prepare` | toàn shop | CTV | owner, accounting, director | Lập, làm mới, hủy kỳ chi |
| `affiliate.payout.approve` | toàn shop | CTV | owner, director | Duyệt kỳ chi, xuất bảng chuyển khoản, ghi đã trả hay lỗi, duyệt hồ sơ nhận tiền (khớp tên thì ghi luôn đã xác thực danh tính) |
| `affiliate.payout_profile.read` | toàn shop | CTV | owner, store_manager, director | Xem số định danh, số tài khoản đầy đủ (mỗi lần ghi nhật ký) |
| `affiliate.settings.manage` | toàn shop | CTV | owner, store_manager, director | Cài đặt chương trình, điều khoản, xác nhận thuế, mở khóa kỳ chi, xóa CTV (gắn cờ, giữ dữ liệu) |
| `shop.settings.manage` | toàn shop | Cài đặt CD-1 | owner | Cài đặt chung: sửa thông tin shop in lên phiếu (đọc chỉ cần đăng nhập); xem, sửa địa chỉ lấy hàng của kho (PQ-2, trước là `fulfillment.settings.manage`). Migration 0817 cấp cho mọi vai trò đang có `fulfillment.settings.manage` |
| `print.templates.read` | none | Cài đặt CD-3 | owner, director | Xem lịch sử mẫu in, so bản cũ với bản mới (đọc mẫu đang dùng chỉ cần đăng nhập). Migration 0823 cấp cho mọi vai trò đang có `fulfillment.settings.manage` |
| `print.templates.manage` | toàn shop | Cài đặt CD-3 | owner, director | Sửa mẫu in, số bản in, quay về mẫu gốc. Migration 0823 cấp như trên |
| `catalog.detail` | none | Phân quyền PQ-2 | owner, controller, reconciler, accounting, store_manager, cashier, cs_lead, cs, purchaser, sales, stock_keeper, stock_staff, director | Xem chi tiết sản phẩm, phân loại của sản phẩm |
| `catalog.create` | none | Phân quyền PQ-2 | owner, controller, accounting, store_manager, stock_keeper, stock_staff, director | Thêm sản phẩm (`createProduct`) ở trạng thái Mới; tạo ở trạng thái khác cần thêm `catalog.status`, thiếu → 403, không tạo gì |
| `catalog.update` | none | Phân quyền PQ-2 | owner, controller, reconciler, store_manager, stock_keeper, stock_staff, director | Sửa sản phẩm: tên, mô tả, bài viết, số đo (`updateProduct`, cùng `catalog.manage`, kiểm trong handler); mẫu mã, thứ tự, màu của ảnh, ảnh gốc, phân loại, nhãn |
| `catalog.status` | none | Phân quyền PQ-2 | owner, controller, accounting, store_manager, stock_keeper, director | Đổi trạng thái sản phẩm (`updateProduct`, cùng `catalog.manage`, kiểm trong handler): chỉ tính khi trạng thái khác bản đang lưu. Tạo sản phẩm ở trạng thái khác Mới (`createProduct`, cùng `catalog.create`) |
| `catalog.delete` | none | Phân quyền PQ-2 | owner, controller, director | Xóa, khôi phục sản phẩm; xem danh sách sản phẩm đã xóa |
| `catalog.image.upload` | none | Phân quyền PQ-2 | owner, controller, store_manager, cs_lead, stock_keeper, stock_staff, director | Gắn ảnh vào sản phẩm (tải tệp lên cần `files.upload`) |
| `catalog.image.delete` | none | Phân quyền PQ-2 | owner, controller, director | Xóa, khôi phục ảnh sản phẩm |
| `catalog.attribute.manage` | none | Phân quyền PQ-2 | owner, controller, store_manager, cs_lead, stock_keeper, director | Thêm, sửa, xóa thuộc tính |
| `catalog.attribute_value.manage` | none | Phân quyền PQ-2 | owner, controller, store_manager, cs_lead, stock_keeper, director | Thêm, sửa, xóa giá trị thuộc tính |
| `catalog.category.manage` | none | Phân quyền PQ-2 | owner, controller, store_manager, cs_lead, stock_keeper, director | Thêm, sửa, lưu trữ danh mục sản phẩm |
| `catalog.brand.manage` | none | Sản phẩm việc 15 | owner, controller, cs_lead | Thêm, sửa, xóa thương hiệu (migration `0926`); xem danh sách thương hiệu chỉ cần `catalog.read` |
| `catalog.wholesale.read` | none | Sản phẩm việc 15 | owner, reconciler, accounting, store_manager, cs_lead, stock_staff, director | Xem giá sỉ; gõ, sửa, bỏ giá sỉ (cùng `catalog.create` hay `catalog.update`), migration `0926`. Thiếu quyền: API sản phẩm không trả `wholesalePrice`; gửi `wholesalePrice` → 403, không ghi gì |
| `catalog.log.read` | none | Sản phẩm việc 15 | owner | Xem lịch sử sửa của một sản phẩm (`listProductHistory`): ai, lúc nào, sửa trường nào; không có giá trị cũ, mới |
| `inventory.balance.read` | theo đích: warehouse | Phân quyền PQ-2 | owner, controller, reconciler, accounting, store_manager, cashier, cs_lead, cs, purchaser, sales, stock_keeper, stock_staff, director | Xem sản phẩm tồn kho, đếm tồn |
| `inventory.documents.read` | theo đích: warehouse | Phân quyền PQ-2 | owner, controller, store_manager, purchaser, stock_keeper, stock_staff, director | Xem danh sách phiếu kho và danh sách gộp xuất nhập kho |
| `inventory.documents.detail` | theo đích: warehouse | Phân quyền PQ-2 | owner, controller, store_manager, purchaser, stock_keeper, stock_staff, director | Xem chi tiết phiếu kho và một phiếu của danh sách gộp |
| `inventory.stocktake.read` | theo đích: warehouse | Phân quyền PQ-2 | owner, controller, reconciler, accounting, store_manager, cs_lead, stock_keeper, stock_staff, director | Xem danh sách, chi tiết phiếu kiểm kho |
| `inventory.move_lines.read` | theo đích: warehouse | Phân quyền PQ-2 | owner, controller, store_manager, stock_keeper, stock_staff, director | Xem danh sách sản phẩm xuất nhập kho |
| `inventory.receipt.create` | theo đích: warehouse | Phân quyền PQ-2 | owner, controller, store_manager, purchaser, stock_keeper, stock_staff, director | Phiếu nhập của nhà cung cấp: tạo, ghi dòng, hủy nháp (cùng `inventory.documents.create`), ghi sổ (cùng `inventory.documents.post`); kiểm trong handler theo phiếu đang lưu |
| `inventory.supplier_return.create` | theo đích: warehouse | Phân quyền PQ-2 | owner, controller, store_manager, purchaser, stock_keeper, stock_staff, director | Phiếu trả hàng nhà cung cấp (phiếu xuất có đối tác nhà cung cấp): như trên |
| `inventory.documents.update` | theo đích: warehouse | Phân quyền PQ-2 | owner, controller, store_manager, stock_keeper, director | Sửa phiếu nhập, xuất đã ghi sổ không phải của nhà cung cấp (cùng `inventory.documents.post`; kiểm trong transaction theo phiếu đang lưu) |
| `inventory.supplier_documents.update` | theo đích: warehouse | Phân quyền PQ-2 | owner, controller, stock_keeper, director | Sửa phiếu nhập, phiếu trả nhà cung cấp đã ghi sổ (như trên); đổi đối tác giữa nhà cung cấp và khác cần cả hai khóa sửa; đổi thành phiếu nhà cung cấp cần thêm `inventory.receipt.create` hay `inventory.supplier_return.create` |
| `inventory.documents.note` | theo đích: warehouse | Phân quyền PQ-2 | owner, controller, store_manager, purchaser, stock_keeper, stock_staff, director | Đổi ghi chú của phiếu đã ghi sổ (cùng khóa sửa phiếu) |
| `inventory.documents.delete` | theo đích: warehouse | Phân quyền PQ-2 | owner | Xóa phiếu nhập, xuất đã ghi sổ |
| `inventory.move_lines.update` | theo đích: warehouse | Phân quyền PQ-2 | owner, controller, stock_keeper, director | Sửa phiếu đã ghi sổ mà đổi số lượng, giá hay thêm dòng (cùng khóa sửa phiếu) |
| `inventory.move_lines.delete` | theo đích: warehouse | Phân quyền PQ-2 | owner | Sửa phiếu đã ghi sổ mà bỏ dòng (cùng khóa sửa phiếu) |
| `order.source.manage` | toàn shop | Phân quyền PQ-2 | owner, controller, store_manager, cs_lead, director | Thêm, sửa nguồn đơn (đọc chỉ cần đăng nhập) |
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
