# ADR-18 — Quyền là cặp (quyền, phạm vi); guard toàn cục; chống CSRF; khóa dịch vụ

Trạng thái: đã duyệt (spec 07-adr, 12/11/2026); câu "không dùng cookie để xác thực" chỉ còn đúng khi `STAFF_AUTH=access`; chế độ `password` dùng cookie phiên, chống gửi lệnh thay bằng `Origin` (ADR-53); đường tải ảnh, video của hộp chat nhận `application/octet-stream` thay cho JSON (ADR-54, chủ shop duyệt 27/12/2026)
Ngày: 12/11/2026
Kiểm bằng: `TestCanTable`, `TestCanProperty` (internal/modules/identity/permissions_test.go); `TestRoutesPublicSetAndPermissions` (tests/arch/routes_test.go); `TestOriginRejectsWrites`, `TestOriginMediaUpload` (internal/httpapi/middleware_test.go); khóa dịch vụ (M5): `TestCheckServiceKey`, `TestServiceKeyPermissions`, `TestCustomRole_RejectsServiceKeyPermission` (internal/modules/identity/servicekeys_test.go); `TestServiceKeysAPI_CreateListRevoke`, `TestServiceKeyRoute_VerifyAndRevoke` (internal/httpapi/handlers_servicekeys_test.go); `TestServiceKeyAuthSeparatedFromAccess`, `TestOriginOnlyForNonServiceWrites` (internal/httpapi/webroute_test.go); `TestRoutesAuthRules` (tests/arch/routes_test.go)

Nội dung đầy đủ: spec `docs/crm/specs/2026-11-10-crm-rieng/07-adr.md`, mục ADR-18. Tệp này không chép lại quyết định.

Mỗi lần gán vai trò kèm phạm vi bắt buộc; không có dòng phạm vi là không có quyền. Guard toàn cục, mặc định từ chối,
route công khai trong danh sách trắng. Thẻ Access chỉ đọc từ header; request ghi phải JSON và có `Origin` hợp lệ
(riêng `uploadConversationMedia` là `application/octet-stream`, vẫn đòi `Origin`).
Website dùng khóa dịch vụ (M5).

## Kiểm ở đâu

- Điểm 1: `TestCanTable`, `TestScopesFor`, `TestCanProperty` (internal/modules/identity/permissions_test.go);
  `TestWarehouseScopedRole` (internal/httpapi/auth_test.go); `TestGrantScopeCheck` (internal/modules/identity/users_test.go).
- Điểm 2: `TestRoutesPublicSetAndPermissions`, `TestRoutesAllServed` (tests/arch/routes_test.go); `TestServerRegistersEveryRoute`
  (internal/httpapi/middleware_test.go); `TestAuthWithoutVerifierDenies` (internal/httpapi/auth_test.go).
- Điểm 3: `TestOriginRejectsWrites`, `TestOriginMediaUpload`, `TestOriginSkipsReads` (internal/httpapi/middleware_test.go); `TestVerify` (internal/adapters/cfaccess/cfaccess_test.go).
- Điểm 4 (khóa dịch vụ băm, thu hồi được): M5, test ở dòng "Kiểm bằng" trên.
