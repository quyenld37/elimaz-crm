// Quyền của người đang dùng, cho mọi màn.
import { useQuery } from "@tanstack/react-query";
import { getMe } from "../../api";
import { unwrap } from "../../app/errors";
import { hasPermission } from "../../app/nav";
import { queryKey } from "../../app/queryClient";

/** Quyền của người xem (đọc từ /api/v1/me); máy chủ vẫn là nơi chặn. */
export function usePerms() {
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const grants = me.data?.grants ?? [];
  return {
    loaded: me.isSuccess,
    userId: me.data?.userId ?? "",
    can: (p: string) => hasPermission(grants, p),
  };
}
