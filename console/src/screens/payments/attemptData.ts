// Lượt thanh toán của đơn, đọc riêng vì dòng danh sách và chi tiết đơn chưa mang theo. Khóa truy vấn theo chủ đề của đơn
// nên đơn đổi là đọc lại.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { listOrderPayments, type Order, type OrderListItem } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { ORDER_TOPIC, entityMeta } from "../don/orderData";
import { bankFloor, payMark, type PayMark } from "./attemptRules";
import { PAY_DEMO, getOrderPaymentAttempt, listOrderPaymentAttempts } from "./pendingApi";

export function useOrderAttempt(orderId: string) {
  return useQuery({
    queryKey: queryKey(ORDER_TOPIC, "payment-attempt", orderId),
    meta: entityMeta(orderId),
    enabled: PAY_DEMO,
    queryFn: () => getOrderPaymentAttempt(orderId),
  });
}

/** Dấu thanh toán của một đơn đang mở. */
export function useOrderPayMark(o: Pick<Order, "id" | "label">): PayMark {
  const now = useNow();
  const q = useOrderAttempt(o.id);
  return payMark(o, { attempt: q.data, loading: q.isLoading, now, fetchedAt: q.dataUpdatedAt });
}

/** Dấu thanh toán của các đơn trong trang danh sách. Khóa nằm dưới "list" để tải lại cùng lúc với danh sách. */
export function useListPayMarks(
  rows: readonly OrderListItem[],
  now: number,
  refetchInterval: number,
): (o: OrderListItem) => PayMark {
  const ids = rows.map((o) => o.id);
  const q = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "list", "payment-attempts", ids),
    enabled: PAY_DEMO && ids.length > 0,
    meta: { realtimeManual: true },
    refetchInterval,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const found = new Map((await listOrderPaymentAttempts(ids)).map((x) => [x.orderId, x.attempt]));
      return new Map(ids.map((id) => [id, found.get(id) ?? null]));
    },
  });
  return (o) => payMark(o, { attempt: q.data?.get(o.id), loading: q.isFetching, now, fetchedAt: q.dataUpdatedAt });
}

/** Số tiền chuyển khoản Hệ thống đã ghi cho đơn; `note`: chưa biết nên chưa cho sửa ô. */
export function useBankFloor(orderId: string | undefined, enabled: boolean): { floor: number; note: string | null } {
  const q = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "payments", orderId ?? ""),
    ...(orderId === undefined ? {} : { meta: entityMeta(orderId) }),
    enabled: PAY_DEMO && enabled && orderId !== undefined,
    queryFn: () => unwrap(listOrderPayments({ path: { id: orderId ?? "" }, query: { limit: 100 } })),
  });
  if (q.data !== undefined) return { floor: bankFloor(q.data.items), note: null };
  if (q.isError) return { floor: 0, note: "Chưa tải được tiền đã nhận nên chưa sửa được ô này" };
  return { floor: 0, note: q.isLoading ? "Đang tải tiền đã nhận…" : null };
}
