// Dữ liệu dùng ở nhiều phần của Chăm sóc khách, và việc tải lại sau khi ghi.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { careKey, countCareTasks, getCareProfile, listCareReasons } from "./careApi";

export const useCareCounts = () => useQuery({ queryKey: careKey("count"), queryFn: countCareTasks });
export const useCareReasons = () => useQuery({ queryKey: careKey("reasons"), queryFn: listCareReasons });
export const useCareProfile = (customerId: string) =>
  useQuery({ queryKey: careKey("profile", customerId), queryFn: () => getCareProfile(customerId) });

/** Tải lại mọi phần sau khi ghi: một kết quả đổi cả danh sách việc, số trên menu, lịch sử và hồ sơ khách. */
export function useCareReload() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: careKey() });
}
