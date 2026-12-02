// Số "hệ thống cần xem" cho mục Cài đặt (H3, H5): việc nền hỏng, không chắc đã gửi, tiến trình ngừng, đọc từ Sức khỏe
// hệ thống (máy chủ đã trả). Chỉ gọi khi người dùng có quyền xem sức khỏe; lỗi hay không quyền thì không hiện số và
// không báo lỗi ở đây (màn Sức khỏe tự báo).
import { useQuery } from "@tanstack/react-query";
import { getPlatformHealth, type Grant } from "../api";
import { unwrap } from "../app/errors";
import { hasPermission } from "../app/nav";
import { queryKey } from "../app/queryClient";
import { processRows } from "../screens/health/healthRules";

export interface SystemAttention {
  dead: number;
  inDoubt: number;
  /** Tên các tiến trình đang ngừng (api, worker, ingest). */
  down: string[];
  /** Số loại lỗi trong 24 giờ. */
  errorKinds: number;
  /** Tổng hiện trên menu: việc hỏng + không chắc đã gửi + tiến trình ngừng. */
  total: number;
}

const NONE: SystemAttention = { dead: 0, inDoubt: 0, down: [], errorKinds: 0, total: 0 };

/** Cùng khóa với màn Sức khỏe nên không gọi thừa; khung chỉ làm mới mỗi phút. */
export function useSystemAttention(grants: readonly Grant[]): SystemAttention {
  const q = useQuery({
    queryKey: queryKey("platform.health"),
    queryFn: () => unwrap(getPlatformHealth()),
    enabled: hasPermission(grants, "platform.health.read"),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const h = q.data;
  if (h === undefined) return NONE;
  const down = processRows(h.processes)
    .filter((p) => p.down)
    .map((p) => p.role);
  return {
    dead: h.queue.dead,
    inDoubt: h.queue.inDoubt,
    down,
    errorKinds: h.errors.length,
    total: h.queue.dead + h.queue.inDoubt + down.length,
  };
}
