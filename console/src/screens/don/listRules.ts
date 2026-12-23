// Quy tắc thuần của danh sách đơn: đơn làm được việc nào của thanh chọn nhiều, câu lý do khi một đơn chưa làm được.
import type { OrderLabel, OrderListItem } from "../../api";
import { ApiError, errorMessage } from "../../app/errors";
import type { OrderRow } from "./pendingApi";

export const EMPTY_HINT: Partial<Readonly<Record<OrderLabel, string>>> = {
  cancel_requested: "Đơn đã gửi hãng mà bị hủy sẽ nằm ở đây cho tới khi hãng xác nhận.",
  awaiting_discount_approval: "Đơn giảm tay vượt mức của shop sẽ nằm ở đây chờ Chủ hoặc Quản lý duyệt.",
  draft: "Đơn nháp giữ hàng tới khi hết hạn rồi tự hủy.",
};

/** "Nhận d/n": d giao xong, n giao xong + hoàn; khách chưa có đơn kết thúc thì không có. */
export function receivedText(o: Pick<OrderListItem, "customerDeliveredCount" | "customerReturnedCount">): string {
  const done = o.customerDeliveredCount ?? 0;
  const ended = done + (o.customerReturnedCount ?? 0);
  return ended > 0 ? `Nhận ${String(done)}/${String(ended)}` : "";
}

// Đơn làm được từng việc của thanh chọn nhiều (máy chủ vẫn kiểm từng đơn).
export const confirmable = (o: OrderListItem) =>
  (o.status === "new" || o.status === "draft") && o.pendingReason !== "discount_approval";
// Như Nhanh: đơn chưa xác nhận cũng gửi hãng được, lúc gửi tự xác nhận trước.
export const sendable = (o: OrderListItem) => (o.status === "confirmed" || confirmable(o)) && o.shipment === undefined;

/** Lý do một đơn chưa làm được, không bảo người dùng tải lại (danh sách tự cập nhật). */
export function bulkReason(e: unknown): string {
  if (e instanceof ApiError && e.code === "version_conflict") return "Đơn vừa đổi ở chỗ khác. Mở đơn để xem bản mới.";
  return errorMessage(e);
}

/** Địa chỉ giao trên một dòng; chưa có thì rỗng. */
export const areaText = (o: Pick<OrderRow, "shipAddress">) =>
  [o.shipAddress?.line, o.shipAddress?.wardName, o.shipAddress?.provinceName]
    .filter((x) => x !== undefined && x !== "")
    .join(", ");
