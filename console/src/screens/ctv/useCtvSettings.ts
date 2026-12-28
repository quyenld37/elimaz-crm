// Cài đặt CTV đọc ở nhiều màn: một khóa cache.
import { useQuery } from "@tanstack/react-query";
import { getAffiliateSettings } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";

export const usePayoutSettings = () =>
  useQuery({ queryKey: queryKey("affiliate", "settings"), queryFn: () => unwrap(getAffiliateSettings()) });

/** Giai đoạn thử đã đủ người: số người tối đa, chưa đủ thì null. Không đọc được cài đặt cũng null, máy chủ vẫn chặn. */
export function usePilotFull(): number | null {
  const s = usePayoutSettings().data;
  return s !== undefined && s.mode !== "on" && (s.activeCount ?? 0) >= s.pilotMaxActive ? s.pilotMaxActive : null;
}
