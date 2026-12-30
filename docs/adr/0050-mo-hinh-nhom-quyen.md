# ADR-50 — Mô hình nhóm quyền: mỗi người một nhóm

Trạng thái: chờ reviewer và chủ shop (PR PQ-3, 25/12/2026). Bổ sung ADR-18 (quyền theo phạm vi) và ADR-46 (thêm
`identity.staff_access` vào nhóm 2). Yêu cầu: `docs/plan/ky-thuat/phan-quyen-may-chu.md`, mục PR PQ-3.
Ngày: 25/12/2026
Kiểm bằng: test ở mục "Kiểm ở đâu".

## Bối cảnh

Mô hình cũ: một nhân viên nhận nhiều vai trò, mỗi lần gán có phạm vi riêng (toàn shop, một kho, một Page). Màn Phân
quyền làm theo Nhanh: mỗi người một nhóm, mỗi nhóm một cột của bảng tích, mỗi dòng một chức năng. Hai mô hình chạy cùng
lúc thì có hai nơi quyết định một người có quyền gì.

## Các hướng

| Hướng | Được | Mất |
|---|---|---|
| **Một dòng cho mỗi người (chọn)** | Database tự bảo đảm một người một nhóm; quyền riêng rỗng khác với không có quyền riêng | Phải viết lại các câu đọc quyền |
| Giữ `user_role_grants`, thêm bảng quyền riêng | Ít sửa hơn | Một người vẫn có thể có hai nhóm; hai nơi quyết định quyền |

## Quyết định

1. **`identity.staff_access` một dòng cho mỗi nhân viên**: `role_id` (NULL: chưa xếp nhóm), `warehouse_ids` (NULL: toàn
   shop; không nhận mảng rỗng), `own_permissions` (NULL: theo nhóm; `'{}'`: không quyền nào). Không có dòng: không quyền
   nào.
2. **Quyền hiệu lực tính ở một chỗ**, view `identity.staff_permissions_v`: nhóm `owner` → mọi khóa của nhóm `owner`
   (đồng bộ đủ mọi khóa sau mỗi lần migrate); `own_permissions` khác NULL → đúng danh sách đó; còn lại → khóa của nhóm
   đang dùng. Nạp người dùng, `StaffHas`, `StaffWithPermissionAt` và lần kiểm lại quyền trong transaction đều đọc view
   này. Số người giữ nhóm và luật "chủ còn hoạt động cuối cùng" hỏi "ai ở nhóm nào" nên đọc `role_id` của
   `staff_access`.
3. **Chọn kho chỉ lọc dữ liệu, không làm mất quyền toàn shop.** Khóa theo đích kho có hiệu lực ở các kho trong
   `warehouse_ids`; mọi khóa khác có hiệu lực toàn shop. Tạo đơn, tạo phiếu đổi hàng vẫn chặn kho ngoài danh sách
   (`AuthUser.InWarehouse`).
4. **Mọi quyền theo Page là mọi Page** với người được xếp nhóm. Ngoại lệ duy nhất là người chuyển từ mô hình cũ, xem mục
   "Chuyển người cũ".
5. **Không cấp quá quyền của mình.** Người gán phải có mọi quyền người kia có trước và sau khi đổi, ở đúng kho đó.
   Người bị giới hạn kho không gán được toàn shop hay kho ngoài danh sách của mình. Không tự sửa mình; `owner` không
   gán được từ màn. **Tài khoản chủ** không khóa, không đổi nhóm, kho hay quyền riêng được qua API, kể cả bởi Chủ khác (409
   `owner_role_locked`, kiểm sau khi khóa dòng `users`); mở khóa thì được. API quyền riêng của PQ-4 phải giữ luật này. Luật
   "còn ít nhất một chủ hoạt động" (`last_owner`) giữ làm lớp chặn cuối.
6. **Đổi nhóm** đưa `own_permissions` về NULL. Đổi kho mà giữ nhóm thì quyền riêng còn nguyên. Người chưa xếp nhóm thì
   lần xếp đầu tiên cũng là đổi nhóm.
7. **Nhóm cố định** (16 với Chủ): 14 nhóm có cột trên bảng tích, và "Nhân viên vận chuyển" (`shipper`, không có cột, chỉ
   `realtime.subscribe`). Không tạo, không lưu trữ nhóm qua API (422 `roles_fixed`). Quyền mẫu của nhóm sinh từ cột tích
   sẵn trong `internal/modules/identity/functions.tsv`.
8. **Số phiên bản** của một người vẫn là `identity.users.version` (đổi nhóm, đổi kho, khóa, mở đều tăng), không thêm cột
   `version` thứ hai trong `staff_access` như bản nháp của plan: hai số cho một người thì màn không biết gửi số nào.

## Bảng chức năng

`functions.tsv` có 438 dòng của Nhanh và các dòng CRM thêm. Mỗi dòng dùng được có một khóa chính (không dòng nào trùng) và
có thể có khóa kèm. Nguyên tắc: tích một dòng không cho thêm việc tên dòng không nói tới; không chắc thì để riêng cho chủ.

Khóa kèm theo bảng "Khóa quyền mới" của plan. Hai chỗ thêm ngoài bảng đó:

| Dòng | Khóa kèm thêm | Vì sao |
|---|---|---|
| Trả lời hội thoại | `conversation.read`, `files.upload` | Không đọc được thì không trả lời được; gửi ảnh cần tải tệp |
| Giao hội thoại cho nhân viên khác | `conversation.read` | Phải mở được hội thoại và danh sách người nhận |

Tám dòng chỉ bổ nghĩa cho một việc khác, tích một mình chưa làm được gì: Copy đơn hàng, Cho tự sửa chiết khấu, Cho phép
sửa giá (cần Thêm đơn hàng hoặc Sửa đơn hàng); Xem giá nhập (cần Danh sách sản phẩm); Đổi cộng tác viên của đơn đã giao
(cần Gán, đổi cộng tác viên của đơn chưa giao); Sửa ghi chú, Sửa sản phẩm, Xóa sản phẩm của phiếu xuất nhập kho (cần Sửa
hóa đơn XNK, hay Sửa nhập/xuất kho với phiếu nhà cung cấp). Không gắn thêm khóa cho chúng, vì như
vậy là cho thêm việc tên dòng không nói tới.

**Ngoại lệ của nguyên tắc trên:** ô "Thêm phiếu nhập nhà cung cấp" và "Thêm phiếu trả nhà cung cấp" kèm
`inventory.documents.create`, `inventory.documents.post` đúng bảng plan, vì API lập và ghi sổ phiếu đòi hai khóa đó. Vì vậy
người chỉ có một trong hai ô cũng lập, ghi sổ được phiếu nhập, xuất khác (không phải của nhà cung cấp).

### Khóa chỉ chủ shop có (`ownerOnly`)

Không nhóm nào nhận được các khóa này cho tới khi có dòng riêng. Người cũ đang có thì vẫn giữ, qua quyền riêng.

| Khóa | Lý do |
|---|---|
| `platform.*`, `audit.read`, `identity.service_keys.manage` | Vận hành hệ thống, nhật ký, khóa của website |
| `reporting.launch.*`, `channel.golive`, `conversation.t2.read`, `inventory.stocktake.opening`, `inventory.legacy_return.create`, `fulfillment.unmatched.read` | Việc của đợt chuyển sang CRM |
| `fulfillment.auto_dispatch.*`, `order.web_intake.manage`, `order.fallback.import` | Công tắc ảnh hưởng cả shop |
| `catalog.import`, `customer.import` | Nhập hàng loạt từ tệp (điều phối chốt cho `catalog.import`) |
| `order.duplicates.resolve`, `fulfillment.manual_status`, `inventory.suppliers.manage`, `live.operate`, `report.export`, `report.exports.manage`, `customer.export` | Dòng tương ứng của bảng tích đang khóa |
| `customer.merge`, `customer.tags.manage`, `customer.feedback.*`, `order.discount.approve`, `fulfillment.correct`, `inventory.aged.read` | Không dòng nào nói tới việc này |
| `cash.statements.*`, `cash.adjust`, `cash.refunds.waive` | Tiền; chưa có dòng |

**28/12/2026, mở thêm màn (PR 14 Đơn hàng):** các khóa sau đi kèm dòng đang có, không thêm ô. Người và nhóm đang có khóa chính
nhận thêm bằng migration 0870.

| Dòng | Khóa kèm thêm |
|---|---|
| Danh sách đơn đặt hàng | `order.requests.read` |
| Sửa đơn hàng | `order.requests.manage`, `fulfillment.callbacks.work`, `cash.payments.record` |
| Sửa sản phẩm | `catalog.launch.publish` |
| Cài đặt Coupon | `promotion.flash.read`, `promotion.flash.manage`, `promotion.birthday.manage` |

**30/12/2026, sự cố giao hàng:** thêm khóa `fulfillment.incidents.work` và ô "Ghi hàng mất/hỏng, kết quả hủy, đóng việc sự cố", tích
sẵn cho Cửa hàng trưởng, Giám đốc. Tách khỏi `fulfillment.correct`, `fulfillment.manual_status` vì hai khóa đó còn đảo đơn Thành công,
ghi giao một phần, ghi tay trạng thái. Migration 0877 thêm cho hai nhóm này kể cả khi đã sửa, và cho ai đang có `fulfillment.correct`.

## Bảng tích và quyền riêng (PQ-4)

1. **Đổi một dòng của nhóm** là tính lại toàn bộ quyền của nhóm từ các dòng đang tích, nên khóa kèm dùng chung chỉ mất khi
   không còn dòng nào cần. Khóa của nhóm không thuộc dòng đang tích nào (chỉ có khi từng sửa bằng `updateRole` cũ) thì mất;
   dòng audit giữ danh sách khóa trước và sau.
2. **Chỉ phần thêm phải nằm trong quyền người gọi**, ở cả ba việc: đổi dòng của nhóm, khởi tạo mặc định, đặt hay bỏ quyền
   riêng. Bớt quyền thì không đòi, để người quản phân quyền thu hẹp được quyền mình không có. Quyền người gọi đọc lại sau khi
   đã khóa dòng, nên người vừa bị gỡ quyền không lấy lại được bằng cách đổi nhóm mình đang ở hay bấm khởi tạo mặc định.
   `updateRole` cũ vẫn đòi cả phần gỡ.
3. **Khởi tạo mặc định** chỉ đụng 14 nhóm có cột và chỉ ghi nhóm có thay đổi. Nhóm lại nhận quyền mẫu mới khi đồng bộ.
4. **Quyền riêng lưu đúng bằng các dòng đã tích.** Người chuyển từ mô hình cũ có thể giữ khóa không dòng nào thể hiện:
   `getStaffPermissions` trả chúng ở `extraKeys`, và khóa kèm còn thiếu ở `missingKeys`. Lưu lại quyền riêng thì `extraKeys`
   mất và khóa kèm được thêm (tính là quyền thêm, theo luật 2). Không âm thầm giữ, vì khi đó màn nói một người có ít quyền hơn
   thật. Tích rỗng lưu `'{}'`, không có cả `realtime.subscribe`.
5. **Danh sách nhân viên cho tab Phân quyền** là route riêng `listStaffBasic` (`identity.roles.manage`): mã, tên hiển thị,
   nhóm, cờ quyền riêng, cờ chủ, trạng thái. Guard nhận một quyền mỗi route; mở `listStaff` cho quyền này sẽ lộ email và kho.

## Chuyển người cũ

Chạy sau migrate, mỗi shop một transaction, chỉ xét người chưa có dòng `staff_access`, nên chạy lại không đổi gì. Chỉ vai
trò còn dùng được tính.

| Đang được gán | Sau khi chuyển |
|---|---|
| `owner` toàn shop (kể cả còn gán khác) | nhóm `owner` |
| Một hay nhiều vai trò, cùng một phạm vi | chưa xếp nhóm; quyền riêng là đúng các quyền đang có hiệu lực; giữ kho hay Page đó |
| Các gán khác phạm vi nhau, hoặc mã kho không đúng dạng chuẩn (mô hình cũ so nguyên văn nên chưa bao giờ có hiệu lực) | chưa xếp nhóm, quyền riêng rỗng; ghi mã người dùng vào log để chủ shop xếp lại |
| Không có gán nào | chưa xếp nhóm, không quyền nào |

Không ai được thêm quyền. Người gán theo một kho mất các khóa mà mô hình cũ không cho hiệu lực ở gán theo kho: khóa quản
trị toàn shop và khóa theo Page. Người gán theo một Page cũng vậy, và không có `order.create` (mô hình cũ chặn họ tạo đơn
ở mọi kho).

**Cột `page_ids`** (không có trong bản nháp của plan): người cũ gán theo một Page mà chuyển thành "mọi Page" là được thêm
quyền đọc hội thoại, trái luật trên. Cột giữ giới hạn Page đó, chỉ được có khi chưa xếp nhóm (CHECK); xếp nhóm là về mọi
Page. Khi không còn ai có `page_ids` thì xóa cột bằng một migration sau.

Năm vai trò cũ (`manager`, `sale`, `warehouse`, `accountant`, `affiliate_manager`) và mọi `custom_*` chuyển `archived`
trong cùng transaction, sau khi đã chuyển người.

## Đường lui về bản trước

`user_role_grants` và `role_permissions` của vai trò cũ không bị xóa hay sửa. Lần chuyển ghi một dòng audit
`identity.role.archive` cho mỗi vai trò vừa lưu trữ. Quay về bản trước:

1. Chạy lại bản cũ của máy chủ. Bản cũ chỉ đọc `user_role_grants`; bảng và view mới nằm yên.
2. Mở lại vai trò, trong ngữ cảnh từng shop, bằng chủ bảng:

   ```sql
   UPDATE identity.roles AS r SET status = 'active', version = version + 1
   WHERE r.status = 'archived' AND r.id::text IN (
     SELECT entity_id FROM identity.audit_logs
     WHERE action = 'identity.role.archive' AND actor_type = 'system');
   ```

Mất: mọi thay đổi nhóm, kho làm sau khi chuyển; người tạo sau khi chuyển chưa có quyền ở bản cũ; người bị hạ quyền ở mô
hình mới có lại quyền cũ, nên phải rà lại trước khi mở cho nhân viên. Muốn chuyển lại lần nữa thì xóa các dòng
`staff_access` trước khi chạy migrate, vì người đã có dòng không được chuyển lại.

Trong lúc đổi bản, tiến trình bản cũ còn chạy sau migrate thấy vai trò đã lưu trữ nên nhân viên (trừ chủ) bị từ chối cho
tới khi bản mới lên. Đây là phía an toàn: mất quyền tạm thời, không thừa quyền, trừ trường hợp gỡ quyền bằng bản cũ ghi
ngay bên dưới.

**Không sửa quyền trong lúc deploy**, từ lúc migrate chạy tới khi không còn tiến trình bản cũ. Bản cũ chỉ ghi
`user_role_grants`, bản mới chỉ đọc `staff_access`:

- Gỡ quyền của một người bằng bản cũ không ăn sang bản mới: ở bản mới người đó vẫn còn quyền, và lần migrate sau cũng không
  sửa lại, vì người đã có dòng `staff_access` không được chuyển lần nữa.
- Người tạo và gán quyền bằng bản cũ chưa có quyền ở bản mới tới lần migrate sau, hoặc tới khi được xếp nhóm ở bản mới.

Cần chặn gấp một người trong lúc này thì **khóa tài khoản**: cả hai bản cùng đọc trạng thái ở `identity.users`. Lên bản mới
xong mới đổi nhóm. Sau deploy, xem audit `identity.user.grants` trong khoảng đó để làm lại lần đổi bị mất.

## Kiểm ở đâu

`internal/modules/identity`: `functions_test.go` (số dòng, ô tích, khóa không trùng, mọi khóa có chỗ), `convert_test.go`
(không ai thêm quyền, chạy lại không đổi), `staff_test.go` (xếp nhóm, kho, chủ, shop khác), `roles_custom_test.go` (sửa quyền
của nhóm). `internal/httpapi`: `function_rows_test.go` (tích một dòng là gọi được API của dòng đó),
`handlers_identity_test.go` (API xếp nhóm), `handlers_permission_matrix_test.go` (API bảng tích, quyền riêng). Luật của bảng
tích và quyền riêng: `internal/modules/identity/matrix_test.go`.
