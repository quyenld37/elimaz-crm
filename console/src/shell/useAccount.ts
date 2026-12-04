// Góc tài khoản dưới menu (mockup nhom-he-thong mục 1): tên, vai trò và email. /api/v1/me chỉ có email và quyền, nên
// tên và vai trò lấy từ danh sách nhân viên và vai trò (cùng khóa với màn Nhân viên) khi người dùng có quyền quản lý
// nhân viên; không có quyền đó thì chỉ còn email (không thêm API).
import { useQuery } from "@tanstack/react-query";
import { listRoles, listStaff, type Grant } from "../api";
import { unwrap } from "../app/errors";
import { hasPermission } from "../app/nav";
import { queryKey } from "../app/queryClient";

export interface Account {
  name: string;
  /** Vai trò của người dùng, vd. "Chủ" hay "Quản lý · Bán hàng"; rỗng khi chưa biết. */
  role: string;
}

export function useAccount(grants: readonly Grant[], userId: string | undefined): Account | null {
  const may = userId !== undefined && hasPermission(grants, "identity.users.manage");
  const staff = useQuery({ queryKey: queryKey("identity.staff"), queryFn: () => unwrap(listStaff()), enabled: may });
  const roles = useQuery({ queryKey: queryKey("identity.roles"), queryFn: () => unwrap(listRoles()), enabled: may });
  const me = staff.data?.find((m) => m.id === userId);
  if (me === undefined) return null;
  const names = [...new Set(me.grants.map((g) => roles.data?.find((r) => r.key === g.roleKey)?.name ?? g.roleKey))];
  return { name: me.displayName, role: names.join(" · ") };
}
