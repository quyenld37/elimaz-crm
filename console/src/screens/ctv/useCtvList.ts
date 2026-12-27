// Danh sách CTV theo bộ lọc, phân trang theo con trỏ; sang trang vẫn giữ dòng cũ tới khi có dòng mới.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { queryKey } from "../../app/queryClient";
import { useCursors } from "../../shared/khung";

export function useCtvList<F extends object, R>(
  name: string,
  filter: F,
  load: (query: F & { cursor?: string }) => Promise<R>,
) {
  const pages = useCursors(filter);
  const after: { cursor?: string } = pages.page;
  const query = { ...filter, ...after };
  const list = useQuery({
    queryKey: queryKey("affiliate", name, query),
    placeholderData: keepPreviousData,
    queryFn: () => load(query),
  });
  return { pages, list };
}
