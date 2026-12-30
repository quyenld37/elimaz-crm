// Lượt thanh toán của đơn, đọc riêng vì dòng danh sách và chi tiết đơn chưa mang theo. Khóa truy vấn theo chủ đề của đơn
// nên đơn đổi là đọc lại.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { listOrderPayments, type Order, type OrderListItem } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { usePerms } from "../../shared/khung";
import { ORDER_TOPIC, entityMeta } from "../don/orderData";
import type { MenuOrder } from "../don/orderMenu";
import { bankFloor, linkAvailability, payMark, type PayMark } from "./attemptRules";
import {
  PAY_DEMO,
  PERM_PAYMENT_SETTINGS_TEMP,
  getOrderPaymentAttempt,
  getPaymentSettings,
  listOrderPaymentAttempts,
} from "./pendingApi";

export const attemptKey = (orderId: string) => queryKey(ORDER_TOPIC, "payment-attempt", orderId);

/** `poll`: popup QR đang mở thì hỏi lại theo nhịp này tới khi lượt đóng, phòng báo hiệu bị lỡ. */
export function useOrderAttempt(orderId: string, poll?: number) {
  return useQuery({
    queryKey: attemptKey(orderId),
    meta: entityMeta(orderId),
    enabled: PAY_DEMO,
    refetchInterval: (q) => (poll !== undefined && q.state.data?.status === "pending" ? poll : false),
    queryFn: () => getOrderPaymentAttempt(orderId),
  });
}

/**
 * Gắn mục Tạo link thanh toán vào menu của một đơn. Công tắc ở Cài đặt chỉ người quản lý thanh toán đọc được (plan máy
 * chủ TT-3); người khác vẫn bấm được, chưa bật thì máy chủ trả lời và popup ghi đúng câu đó.
 */
export function usePayLink(): (m: MenuOrder, codAmount: number) => MenuOrder {
  const { can } = usePerms();
  const { data } = useQuery({
    queryKey: queryKey("cash.payment_settings"),
    enabled: PAY_DEMO && can(PERM_PAYMENT_SETTINGS_TEMP),
    queryFn: getPaymentSettings,
  });
  return (m, codAmount) => (PAY_DEMO ? { ...m, payLink: linkAvailability({ ...m, codAmount }, data) } : m);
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
