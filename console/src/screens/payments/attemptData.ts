// Lượt thanh toán của đơn: nằm sẵn trong getOrder (paymentAttempt); dòng danh sách chỉ có nhãn và hạn (paymentExpiresAt).
import { useQuery } from "@tanstack/react-query";
import {
  createOrderPaymentLink,
  getPaymentSettings,
  listOrderPayments,
  listOrders,
  type ListOrdersData,
  type Order,
  type OrderListItem,
  type OrderPage,
  type PaymentAttempt,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { PERM, usePerms } from "../../shared/khung";
import { ORDER_TOPIC, entityMeta, fetchOrder, orderKey } from "../don/orderData";
import type { MenuOrder } from "../don/orderMenu";
import { attemptMark, bankFloor, linkAvailability, payMark, type PayMark } from "./attemptRules";

/**
 * Lượt mới nhất của đơn, null: chưa có lượt nào. Chung bộ nhớ với useOrder. `poll`: popup QR đang mở thì hỏi lại theo nhịp
 * này tới khi lượt đóng, phòng báo hiệu bị lỡ.
 */
export function useOrderAttempt(orderId: string, poll?: number) {
  return useQuery({
    queryKey: orderKey(orderId),
    meta: entityMeta(orderId),
    refetchInterval: (q) => (poll !== undefined && q.state.data?.paymentAttempt?.status === "pending" ? poll : false),
    queryFn: () => fetchOrder(orderId),
    select: (o) => o.paymentAttempt ?? null,
  });
}

/**
 * Tạo link, hay lấy lại link còn hạn. Máy chủ không lưu câu trả lời có link: gửi lại cùng khóa thì báo already_processed,
 * khi đó đọc link từ đơn.
 */
export async function createLink(key: string, orderId: string): Promise<PaymentAttempt> {
  try {
    const { attempt, linkUrl } = await unwrap(
      createOrderPaymentLink({ path: { id: orderId }, headers: { "Idempotency-Key": key } }),
    );
    return { ...attempt, linkUrl };
  } catch (e) {
    if (!(e instanceof ApiError && e.code === "already_processed")) throw e;
    const { paymentAttempt } = await fetchOrder(orderId);
    if (paymentAttempt === undefined) throw e;
    return paymentAttempt;
  }
}

/**
 * Gắn mục Tạo link thanh toán vào menu của một đơn. Công tắc ở Cài đặt chỉ người quản lý thanh toán đọc được (plan máy
 * chủ TT-3); người khác vẫn bấm được, chưa bật thì máy chủ trả lời và popup ghi đúng câu đó.
 */
export function usePayLink(): (m: MenuOrder, codAmount: number) => MenuOrder {
  const { can } = usePerms();
  const { data } = useQuery({
    queryKey: queryKey("cash.payment_settings"),
    enabled: can(PERM.paymentSettings),
    queryFn: () => unwrap(getPaymentSettings()),
  });
  return (m, codAmount) => ({ ...m, payLink: linkAvailability({ ...m, codAmount }, data) });
}

/** Dấu thanh toán của một đơn đang mở. */
export function useOrderPayMark(o: Pick<Order, "id" | "label" | "prepaid">): PayMark {
  const now = useNow();
  const q = useOrderAttempt(o.id);
  return attemptMark(o, q.data ?? null, now, q.dataUpdatedAt);
}

/** Một trang đơn kèm giờ máy chủ lúc trả lời: hạn trên dòng không có giờ máy chủ đi cùng như ở getOrder. */
export type OrderPageAt = OrderPage & { serverNow: string; fetchedAt: number };

export async function readOrderPage(query: NonNullable<ListOrdersData["query"]>): Promise<OrderPageAt> {
  const call = listOrders({ query });
  const page = await unwrap(call);
  const fetchedAt = Date.now();
  const date = Date.parse((await call).response?.headers.get("Date") ?? "");
  return { ...page, fetchedAt, serverNow: new Date(Number.isNaN(date) ? fetchedAt : date).toISOString() };
}

/** Dấu thanh toán của một dòng trong trang. */
export function rowPayMark(o: OrderListItem, page: OrderPageAt | undefined, now: number): PayMark {
  const { paymentExpiresAt: expiresAt } = o;
  const deadline = expiresAt === undefined || page === undefined ? undefined : { expiresAt, serverNow: page.serverNow };
  return payMark(o, deadline, now, page?.fetchedAt ?? now);
}

/** Số tiền chuyển khoản Hệ thống đã ghi cho đơn; `note`: chưa biết nên chưa cho sửa ô. */
export function useBankFloor(orderId: string | undefined, enabled: boolean): { floor: number; note: string | null } {
  const q = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "payments", orderId ?? ""),
    ...(orderId === undefined ? {} : { meta: entityMeta(orderId) }),
    enabled: enabled && orderId !== undefined,
    queryFn: () => unwrap(listOrderPayments({ path: { id: orderId ?? "" }, query: { limit: 100 } })),
  });
  if (q.data !== undefined) return { floor: bankFloor(q.data.items), note: null };
  if (q.isError) return { floor: 0, note: "Chưa tải được tiền đã nhận nên chưa sửa được ô này" };
  return { floor: 0, note: q.isLoading ? "Đang tải tiền đã nhận…" : null };
}
