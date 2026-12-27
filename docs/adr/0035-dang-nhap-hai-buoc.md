# ADR-35 — Đăng nhập hai bước; tài khoản và đăng nhập nằm trong CRM

Trạng thái: thay bởi ADR-53 (26/12/2026, chờ reviewer): đường mật khẩu không kèm bước hai, không còn cửa sổ 24 giờ và tên miền
riêng. Phần kiểm thẻ Access và dấu bước hai còn hiệu lực khi `STAFF_AUTH=access` (mặc định). Trước đó: đã duyệt (spec 07-adr,
15/11/2026), thay ADR-10 và mục 6 của ADR-30
Ngày: 15/11/2026
Kiểm bằng: `TestAuthTokens`, `TestAuthUsersAndGrants` (internal/httpapi/auth_test.go); `TestCheckMFA`, `TestCheckMFAProperty` (internal/modules/identity/permissions_test.go); `TestVerify` (internal/adapters/cfaccess/cfaccess_test.go); đường đăng nhập riêng: chưa từng làm, thay bằng ADR-53

Nội dung đầy đủ: spec `docs/crm/specs/2026-11-10-crm-rieng/07-adr.md`, mục ADR-35. Tệp này không chép lại quyết định.

CRM tự giữ bảng người dùng, vai trò, phiên. Đường chính: Cloudflare Access với nhà cung cấp danh tính bắt buộc hai
bước, API kiểm thẻ có dấu đã qua bước hai. Đường riêng của CRM: mật khẩu cộng bước hai, tắt sẵn, bật có hạn 24 giờ.
Không tự viết phần mật mã.

## Kiểm ở đâu

- Thẻ Access thiếu dấu bước hai bị từ chối: `TestAuthTokens` (internal/httpapi/auth_test.go); `TestCheckMFA`, `TestCheckMFAProperty`
  (internal/modules/identity/permissions_test.go); chữ ký, hạn, xoay khóa: `TestVerify`, `TestKeyRotation` (internal/adapters/cfaccess/cfaccess_test.go).
- Khóa tài khoản có hiệu lực ngay ở đường Access: `TestAuthUsersAndGrants` (auth_test.go); `TestLock_LastOwner` (internal/modules/identity/staff_test.go).
- Mật khẩu, khóa tạm, phiên: ADR-53.
