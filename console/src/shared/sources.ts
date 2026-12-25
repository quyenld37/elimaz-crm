// Danh sách nguồn đơn, dùng chung: form đơn và danh sách đơn đọc, màn Cài đặt → Nguồn đơn hàng và popup thêm nguồn sửa.
import { useQuery } from "@tanstack/react-query";
import { listTrafficSources } from "../api";
import { unwrap } from "../app/errors";
import { queryKey } from "../app/queryClient";

export const sourcesKey = queryKey("order.changed", "traffic-sources");

/** Mọi nguồn đơn, kể cả nguồn đang ẩn (đơn cũ vẫn phải gọi đúng tên). */
export const useSourceList = () => useQuery({ queryKey: sourcesKey, queryFn: () => unwrap(listTrafficSources()) });
