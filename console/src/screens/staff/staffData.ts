// Ba thứ tab Nhân viên đọc: danh sách người, nhóm quyền, kho. Ghi xong thì tải lại cả chủ đề "identity.staff".
import { useQuery } from "@tanstack/react-query";
import { listRoles, listStaff, listWarehouses } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { usePerms } from "../../shared/khung";

export const STAFF_KEY = queryKey("identity.staff");

export function useStaffData() {
  const staff = useQuery({ queryKey: queryKey("identity.staff", "rows"), queryFn: () => unwrap(listStaff()) });
  const roles = useQuery({ queryKey: queryKey("identity.roles"), queryFn: () => unwrap(listRoles()) });
  // Không xem được kho thì không hỏi (máy chủ trả 403): warehouses null, phần còn lại của tab vẫn dùng.
  const { can, loaded } = usePerms();
  const stock = can("inventory.read");
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouse", "all"),
    queryFn: () => unwrap(listWarehouses()),
    enabled: stock,
  });
  const all = [staff, roles, warehouses];
  const places = stock ? warehouses.data : loaded ? null : undefined;
  const failed = all.find((q) => q.data === undefined && q.isError);
  return {
    data:
      staff.data === undefined || roles.data === undefined || places === undefined
        ? undefined
        : { staff: staff.data, roles: roles.data, warehouses: places },
    error: failed?.error,
    retry: () => {
      for (const q of all) if (q.isError) void q.refetch();
    },
    /** Đọc lại bản mới nhất của một người (sau khi máy chủ báo người khác vừa sửa). */
    fresh: async (id: string) => (await staff.refetch()).data?.find((s) => s.id === id),
  };
}
export type StaffData = NonNullable<ReturnType<typeof useStaffData>["data"]>;

/** 14 nhóm và Nhân viên vận chuyển; tài khoản chủ không chọn được. */
export const roleOptions = (roles: StaffData["roles"]) =>
  roles.filter((r) => r.status === "active" && r.key !== "owner");
