# Yêu cầu chức năng — Bỏ dọn dữ liệu kinh doanh (Task 713)

## Phần chủ shop điền

**Mục tiêu:** chủ shop giữ mọi dữ liệu kinh doanh mãi mãi: thứ bị xóa chỉ mang cờ "đã xóa", máy chủ không bao giờ tự
xóa hẳn hay ẩn danh (chủ shop chốt 17/12/2026 tối, nguyên văn "Chọn B"). Lịch dọn của worker chạy lại được (hiện cả
lượt dọn theo cửa hàng bị hủy mỗi 5 phút vì bước xóa lượt bấm CTV lỗi phân quyền).

**Ai dùng, ở màn nào:** không ai bấm; lịch `platform.cleanup_tenant` của worker (mỗi 5 phút). Màn "Đã xóa" của Khách,
Sản phẩm, Nhà cung cấp giữ nguyên: khôi phục trong 30 ngày tính từ ngày xóa.

**Các ca**

| # | Loại | Tình huống (có số thật) | Kết quả mong muốn |
|---|---|---|---|
| 1 | Thường | Khách "Chị Lan", SĐT, ghi chú, xóa mềm 31 ngày trước; worker chạy lịch dọn theo cửa hàng xong | Khách còn tên "Chị Lan", còn ghi chú, `purged_at` vẫn trống; không có audit `customer.purge` |
| 2 | Thường | Nhà cung cấp SĐT 0912345678, ghi chú, xóa 31 ngày; lịch dọn chạy xong | Còn SĐT, ghi chú, `purged_at` trống |
| 3 | Thường | Lượt bấm link CTV 91 ngày trước; lịch dọn chạy xong | Lượt bấm còn nguyên |
| 4 | Thường (rác máy vẫn dọn) | Khóa chống bấm trùng hết hạn 1 giờ trước; lịch dọn chạy xong | Khóa bị xóa |
| 5 | Thường (rác máy vẫn dọn) | Việc nền xong 31 ngày, bản nhận webhook 31 ngày | Bị xóa (như cũ) |
| 6 | Lỗi cũ | Worker chạy hai lịch dọn | Cả hai việc `task.platform.cleanup*` thành `done` (không còn hủy vì lỗi phân quyền): `TestWorkerRoleRunsSchedules` xanh |
| 7 | Giữ hành vi | Khách xóa 31 ngày, bấm Khôi phục | Vẫn bị từ chối (hết hạn khôi phục), như hiện nay; máy chủ tính theo ngày xóa, không theo mốc "đã dọn" |
| 8 | Thường (đợt 2, chủ shop 17/12: "ko xóa nhé, dữ liệu vận hành mà lại mang đi xóa ko được, xử lý nốt đi") | Hội thoại có tin gửi 25 tháng trước, ảnh đính kèm, ảnh đại diện; worker chạy | Không còn lịch `conversation.retention`: tin, tệp, ảnh đại diện, hội thoại còn nguyên |
| 9 | Giữ hành vi | Hội thoại mới, đọc 20 tin lịch sử từ Facebook có tin 25 tháng trước | Như cũ: không nhập tin cũ hơn `CONVERSATION_RETENTION_MONTHS` (mặc định 24); chỉ là bộ lọc lúc nhập, không xóa gì |

**Không làm:** không đổi hạn khôi phục 30 ngày; không đụng lịch `platform.data_deletion` (yêu cầu xóa của Meta, Task 179, giữ cả ở đợt 2);
không đụng hàm dọn khóa chống trùng, báo phí ship quá 7 ngày, xem trước phí đổi địa chỉ, tệp Excel nhập đơn dự phòng
30 ngày, việc nền xong, số đo tải, bản nhận webhook; không sửa migration cũ (cột `purged_at`, bảng `*.erased_customers`,
cờ `app.erasure` ở lại, chỉ không còn ai ghi).

**Pháp lý (chủ shop đã biết và chọn):** Nghị định 13/2023 cho khách quyền yêu cầu xóa dữ liệu cá nhân; bỏ xóa tự động
thì khi khách yêu cầu phải xóa tay.

## Phần agent điền

**Kế hoạch:** gỡ khỏi `cmd/crm/main.go` các hàm dọn theo cửa hàng `softDeleteCleanups()` (mẫu, khách, nhà cung cấp đã
xóa; che dữ liệu khách ở chat, đơn, vận đơn, tệp đính kèm) và `affiliate.CleanupClicks`; xóa luôn các hàm đó, test của
chúng, câu sqlc chỉ chúng dùng, phần chung chỉ chúng dùng (`datadeletion/erasure.go`, `testkit/erasuretest`). Giữ
`mods.M3.Cleanups` (báo phí, xem trước đổi địa chỉ), `mods.M7.Cleanups` (tệp Excel dự phòng), lịch dọn chung. Câu chữ
màn Khách "quá hạn thì xóa hẳn" / "máy chủ dọn đi" sửa cho đúng hành vi mới. Test: mở rộng `TestWorkerRoleRunsSchedules`
(chạy tệp worker thật) cho ca 1–6.

**Chủ shop duyệt:** OK 17/12/2026 (phiên điều phối, "Chọn B").

## Quyết định

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn (một lần / mỗi lần; ước ghi "ước") | Cách khác |
|---|---|---|---|---|---|
| 17/12 | Bỏ hẳn 5 nhóm hàm dọn dữ liệu kinh doanh (xóa mã, không bọc điều kiện) | Không mất dữ liệu kinh doanh; lịch dọn chạy lại; bớt ~2.000 dòng mã cần giữ | Khách yêu cầu xóa (NĐ 13/2023) phải xóa tay; bảng lượt bấm CTV lớn dần (ước vài trăm byte mỗi lượt) | Dựng: ước 1 phiên / mỗi lần dùng: 0 | A: chỉ sửa quyền cho bước xóa lượt bấm (giữ xóa, ẩn danh tự động) — chủ shop không chọn |
| 17/12 | Giữ cột `purged_at`, bảng `erased_customers`, trigger cờ `app.erasure` trong database | Không cần migration thu hẹp (vùng rủi ro); câu đọc "Đã xóa" vẫn đúng | Cột, bảng thừa không ai ghi | 0 | Migration DROP: thêm rủi ro, không ai cần |
| 17/12 | Đợt 2: bỏ hẳn lịch `conversation.retention` (xóa tin chat, tệp, ảnh đại diện, hội thoại quá 24 tháng) | Giữ trọn lịch sử chat | Bảng tin nhắn và kho tệp lớn dần (ước, chưa đo); chính sách quyền riêng tư không còn hứa "giữ tối đa 24 tháng" | Dựng: ước nửa phiên / mỗi lần dùng: 0 | Đổi hạn sang dài hơn (vd 60 tháng): vẫn là xóa, chủ shop không chọn |
| 17/12 | Đợt 2: giữ `CONVERSATION_RETENTION_MONTHS` làm bộ lọc của lệnh đọc lịch sử tin (không nhập tin quá 24 tháng) | Không đổi hành vi nào khác ngoài việc xóa; không đổi cấu hình máy chủ | Tên biến còn chữ "retention" dù không còn xóa | 0 | Bỏ bộ lọc, nhập cả tin cũ: đổi hành vi không ai yêu cầu |
| 17/12 | Đợt 2: giữ trigger cờ `app.retention` trong database | Không migration (vùng rủi ro) | Trigger thừa không ai bật cờ | 0 | Migration bỏ trigger |

## Kết quả

| Ca | Test | Kết quả |
|---|---|---|
| 1–6 | `tests/e2e TestWorkerRoleRunsSchedules` | đỏ trước khi sửa (lượt dọn theo tenant không xong), xanh sau (`ok … 7.094s`) |
| 7 | `TestDeleteCustomer_TenantExpired`, `TestRestoreProduct_Expired`, `TestSupplierSoftDelete_TenantExpired` | xanh (ci-task run 50081920481) |
| 8 | `internal/modules/conversation` `TestWiring` (không còn lịch `conversation.retention`), `cmd/crm` `TestWireM4_Frame` | đỏ trước khi gỡ, xanh sau (chạy máy, không cần database) |
| 9 | không đổi mã của bộ lọc (`retentionCutoff`, `insertHistory`); chưa có test riêng từ Task 164, ghi ở "Việc phát hiện thêm" của tệp task | test lệnh đọc lịch sử có sẵn (`TestFetchHistory_*`) vẫn chạy trong ci-task |
