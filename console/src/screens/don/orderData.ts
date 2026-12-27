// Dữ liệu dùng chung của màn Đơn: khóa truy vấn theo chủ đề realtime order.changed (src/app/queryClient.ts), nguồn
// đơn. Truy vấn của một đơn mang meta realtimeEntity để báo hiệu của đơn khác không tải lại nó.
import { useQueries, useQuery, type QueryClient } from "@tanstack/react-query";
import {
  getOrder,
  getOrderSettings,
  getOrderTimeline,
  getReturn,
  listWarehouses,
  searchVariants,
  type Order,
} from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey, type RealtimeMeta } from "../../app/queryClient";
import { usePerms } from "../../shared/khung";
import { useSourceList } from "../../shared/sources";
import type { ScopedOrder } from "./pendingApi";

/** Chủ đề realtime của đơn (cùng chữ với máy chủ). */
export const ORDER_TOPIC = "order.changed";

export const orderKey = (id: string) => queryKey(ORDER_TOPIC, "detail", id);
export const timelineKey = (id: string) => queryKey(ORDER_TOPIC, "timeline", id);

/** Lịch sử của đơn id (mục Hoạt động, ngày giao thành công của hộp Trả/đổi). */
export function useTimeline(id: string) {
  return useQuery({
    queryKey: timelineKey(id),
    meta: entityMeta(id),
    queryFn: () => unwrap(getOrderTimeline({ path: { id } })),
  });
}
/** Kho để xem số bán được: kho của đơn, đơn mới thì kho đầu tiên đang dùng. Không có quyền xem kho → undefined. */
export function useOrderWarehouse(o: Pick<Order, "warehouseId"> | undefined): string | undefined {
  const canStock = usePerms().can("inventory.read");
  const q = useQuery({
    queryKey: queryKey(TOPICS.balance, "warehouses"),
    enabled: canStock && o?.warehouseId === undefined,
    queryFn: () => unwrap(listWarehouses()),
  });
  if (!canStock) return undefined;
  return o?.warehouseId ?? q.data?.find((w) => w.status === "active")?.id;
}

/** Tồn ở kho warehouse của từng món trong đơn, cùng thứ tự với items. Không xem được sản phẩm thì không hỏi. */
export function useItemStock(items: readonly { sku: string }[], warehouse: string | undefined) {
  const enabled = usePerms().can("catalog.read");
  return useQueries({
    queries: items.map((it) => ({
      queryKey: queryKey("catalog.changed", "variant-search", it.sku, 5, warehouse ?? ""),
      queryFn: () =>
        unwrap(
          searchVariants({
            query: { q: it.sku, limit: 5, ...(warehouse === undefined ? {} : { warehouseId: warehouse }) },
          }),
        ),
      enabled,
    })),
  });
}
export const entityMeta = (id: string): RealtimeMeta => ({ realtimeEntity: id });

export const fetchOrder = (id: string): Promise<ScopedOrder> => unwrap(getOrder({ path: { id } }));

/** Một đơn; chỉ tải lại khi báo hiệu order.changed đúng đơn này. */
export function useOrder(id: string) {
  return useQuery({
    queryKey: orderKey(id),
    meta: entityMeta(id),
    queryFn: () => fetchOrder(id),
  });
}

/** Phiếu trả của đơn orderId (tải lại khi đơn đó đổi: nhận, đóng, hủy phiếu đều báo order.changed của đơn). */
export function useReturn(orderId: string, returnId: string) {
  return useQuery({
    queryKey: queryKey(ORDER_TOPIC, "return", returnId),
    meta: entityMeta(orderId),
    queryFn: () => unwrap(getReturn({ path: { returnId } })),
  });
}

export function useSources() {
  const q = useSourceList();
  const items = q.data?.items ?? [];
  return {
    items,
    nameOf: (id: string | undefined) => (id === undefined ? "" : (items.find((s) => s.id === id)?.name ?? "")),
  };
}

/** `enabled` = false: chưa đọc. */
export function useOrderSettings(enabled = true) {
  return useQuery({ queryKey: queryKey(ORDER_TOPIC, "settings"), queryFn: () => unwrap(getOrderSettings()), enabled });
}

/**
 * Sau một lệnh ghi thành công: đọc lại đơn và lịch sử. Không đặt thân trả về của lệnh ghi vào bộ nhớ: thân đó (orderOut)
 * thiếu trường của chi tiết (editScope, khách, phiếu trả, tên tỉnh xã) mà nút và thẻ của màn cần.
 */
export function reloadOrder(qc: QueryClient, id: string) {
  void qc.invalidateQueries({ queryKey: orderKey(id) });
  void qc.invalidateQueries({ queryKey: timelineKey(id) });
}
