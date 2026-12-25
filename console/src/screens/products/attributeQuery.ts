// Thuộc tính: danh sách dùng chung cho màn Thuộc tính và form sản phẩm, và các lệnh ghi dùng ở nhiều hơn một chỗ.
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { addAttributeValue, deleteAttribute, deleteAttributeValue, listAttributes } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";

export const attributesKey = queryKey(TOPICS.product, "attributes");

export const attributesQuery = { queryKey: attributesKey, queryFn: () => unwrap(listAttributes()) };

export const useAttributes = () => useQuery(attributesQuery);

/** Sau một lần ghi: tên màu, size nằm cả ở danh sách sản phẩm, popup chi tiết, form và lịch sử nhập xuất. */
export const reloadAttributes = (qc: QueryClient) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: [TOPICS.product] }),
    qc.invalidateQueries({ queryKey: [TOPICS.balance] }),
  ]);

/** Sửa, xóa: mã và `version` đi cùng trong một thân để khóa chống trùng đổi theo đúng thứ đang thao tác. */
export interface Versioned {
  id: string;
  version: number;
}

export const addValue = (key: string, { id, value }: { id: string; value: string }) =>
  unwrap(addAttributeValue({ path: { id }, body: { value }, headers: { "Idempotency-Key": key } }));
export const removeAttribute = (key: string, { id, version }: Versioned) =>
  unwrap(deleteAttribute({ path: { id }, body: { version }, headers: { "Idempotency-Key": key } }));
export const removeValue = (key: string, { id, version }: Versioned) =>
  unwrap(deleteAttributeValue({ path: { id }, body: { version }, headers: { "Idempotency-Key": key } }));
