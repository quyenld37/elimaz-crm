// Nhân viên để lọc và giao đơn. Không có quyền đọc danh sách nhân viên thì chỉ có chính mình.
import { useQuery } from "@tanstack/react-query";
import { listStaff } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { usePerms } from "../../shared/khung";

export function useStaff(): readonly { id: string; name: string }[] {
  const { can, userId } = usePerms();
  const q = useQuery({
    queryKey: queryKey("identity.staff"),
    enabled: can("identity.users.manage"),
    queryFn: () => unwrap(listStaff()),
  });
  const list = (q.data ?? []).filter((u) => u.status === "active").map((u) => ({ id: u.id, name: u.displayName }));
  return list.length > 0 || userId === "" ? list : [{ id: userId, name: "Tôi" }];
}
