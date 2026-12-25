// Đọc một phiếu; xem, sửa, xóa dùng chung bộ đệm.
import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { getStockMove, type StockMoveDetail } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";

export const useStockMove = (key: string, opts: Pick<UseQueryOptions<StockMoveDetail>, "refetchOnMount"> = {}) =>
  useQuery({
    queryKey: queryKey(TOPICS.balance, "move", key),
    queryFn: () => unwrap(getStockMove({ path: { key } })),
    ...opts,
  });
