package httpapi

import (
	"net/http"
	"slices"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// selfWriteOperations: các route ghi x-authenticated, chỉ chạm phiên, tài khoản của chính người gọi (ADR-53 quyết định 13); người chưa
// có quyền nào cũng phải thoát ra được. Cùng danh sách với tools/routegen.
func selfWriteOperations() []string {
	return []string{opLogout, opRevokeMySession, opUpdateMyAccount, opChangeMyPassword}
}

// guard là chốt quyền toàn cục, mặc định từ chối (ADR-18 điểm 2; vùng rủi ro cao): mọi route không công khai đi qua
// đây sau auth. Không có nhân viên trong ctx → 403 forbidden. Route Authenticated (x-authenticated, route đọc và selfWriteOperations:
// trả dữ liệu của chính người gọi như /me, Task 315; hoặc dữ liệu danh mục không nhạy cảm của shop: tỉnh xã, thông tin
// shop in lên phiếu (CD-1), mẫu in (CD-3), nguồn đơn (PQ-1)) chỉ cần có nhân viên — auth đã từ chối thẻ sai và tài khoản bị
// khóa. Route khác: không khai quyền, hay identity.Can(user, route.Permission, nil) sai → 403. Quyền theo đích
// (conversation.read…) qua guard khi có ít nhất một grant; handler kiểm đích bằng identity.Can với Scope cụ thể.
func guard(rt Route, next http.Handler) http.Handler {
	perm := identity.Permission(rt.Permission)
	authOnly := rt.Authenticated && perm == "" && (!rt.Write || slices.Contains(selfWriteOperations(), rt.OperationID))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, ok := authUser(r.Context())
		if !ok || (!authOnly && (perm == "" || !identity.Can(u, perm, nil))) {
			writeError(w, r, http.StatusForbidden, codeForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}
