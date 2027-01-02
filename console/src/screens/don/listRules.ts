// Quy tắc thuần của danh sách đơn: đơn làm được việc nào của thanh chọn nhiều, câu lý do khi một đơn chưa làm được.
import { addressText } from "../../shared/address";
import type { OrderLabel, OrderListItem } from "../../api";
import { ApiError, errorMessage } from "../../app/errors";
import { formatCount } from "../../shared/khung";

export const EMPTY_HINT: Partial<Readonly<Record<OrderLabel, string>>> = {
  awaiting_payment: "Chưa có đơn nào đang chờ khách chuyển khoản.",
  cancel_requested: "Đơn đã gửi hãng mà bị hủy sẽ nằm ở đây cho tới khi hãng xác nhận.",
};

/** "Nhận d/n": d giao xong, n giao xong + hoàn; khách chưa có đơn kết thúc thì không có. */
export function receivedText(o: Pick<OrderListItem, "customerDeliveredCount" | "customerReturnedCount">): string {
  const done = o.customerDeliveredCount ?? 0;
  const ended = done + (o.customerReturnedCount ?? 0);
  return ended > 0 ? `Nhận ${String(done)}/${String(ended)}` : "";
}

/** Khách đã trả; đơn trả hàng không thu tiền nên là 0. */
export const paidOf = (o: Pick<OrderListItem, "kind" | "grandTotal" | "codAmount">) =>
  o.kind === "customer_return" ? 0 : o.grandTotal - o.codAmount;

/** Đơn đang chờ khách chuyển khoản: máy chủ từ chối xác nhận, gửi hãng; in thì màn không cho. */
export const awaitsPayment = (o: Pick<OrderListItem, "label">) => o.label === "awaiting_payment";

/** Dòng báo của thanh chọn nhiều: bao nhiêu đơn chờ chuyển khoản bị bỏ qua; chờ hết thì vì sao các nút khóa. */
export function bulkHold(chosen: readonly OrderListItem[]): string | undefined {
  const n = chosen.filter(awaitsPayment).length;
  if (n === 0) return undefined;
  const waiting = `${formatCount(n)} đơn chờ khách chuyển khoản`;
  return n === chosen.length
    ? `${waiting}, chưa xác nhận, gửi hãng hay in được`
    : `Bỏ qua ${waiting} khi xác nhận, gửi hãng, in`;
}

// Đơn làm được từng việc của thanh chọn nhiều (máy chủ vẫn kiểm từng đơn).
export const confirmable = (o: OrderListItem) =>
  (o.status === "new" || o.status === "draft") && o.pendingReason !== "discount_approval" && !awaitsPayment(o);
// Như Nhanh: đơn chưa xác nhận cũng gửi hãng được, lúc gửi tự xác nhận trước.
export const sendable = (o: OrderListItem) => (o.status === "confirmed" || confirmable(o)) && o.shipment === undefined;

/** Lý do một đơn chưa làm được, không bảo người dùng tải lại (danh sách tự cập nhật). */
export function bulkReason(e: unknown): string {
  if (e instanceof ApiError && e.code === "version_conflict") return "Đơn vừa đổi ở chỗ khác. Mở đơn để xem bản mới.";
  return errorMessage(e);
}

/** Địa chỉ giao trên một dòng; chưa có thì rỗng. */
export const areaText = (o: Pick<OrderListItem, "shipAddress">) => addressText(o.shipAddress);
