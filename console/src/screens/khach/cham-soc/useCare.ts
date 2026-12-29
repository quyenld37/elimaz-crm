// Dữ liệu dùng ở nhiều phần của Chăm sóc khách, và việc tải lại sau khi ghi.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCursors } from "../../../shared/khung";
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

/** Danh sách nhiều trang của Chăm sóc khách: đổi bộ lọc thì về trang đầu, trang cũ còn đó tới khi có trang mới. */
export function useCareList<F extends object, T>(
  what: string,
  filter: F,
  fetch: (q: F & { cursor?: string }) => Promise<T>,
) {
  const pages = useCursors(filter);
  const query = { ...filter, ...pages.page };
  const list = useQuery({
    queryKey: careKey(what, query),
    placeholderData: keepPreviousData,
    queryFn: () => fetch(query),
  });
  return { pages, list };
}
