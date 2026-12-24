// Danh sách thuộc tính, dùng chung cho màn Thuộc tính và form sản phẩm.
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { TOPICS, queryKey } from "../../app/queryClient";
import { listAttributeRows } from "./pendingApi";

export const attributesKey = queryKey(TOPICS.product, "attributes");

export const attributesQuery = { queryKey: attributesKey, queryFn: listAttributeRows };

export const useAttributes = () => useQuery(attributesQuery);

/** Sau một lần ghi: tên màu, size nằm cả ở danh sách sản phẩm, popup chi tiết, form và lịch sử nhập xuất. */
export const reloadAttributes = (qc: QueryClient) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: [TOPICS.product] }),
    qc.invalidateQueries({ queryKey: [TOPICS.balance] }),
  ]);
