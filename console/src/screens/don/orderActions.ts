// Lệnh ghi của một đơn dùng chung cho chi tiết đơn và thao tác nhiều đơn ở danh sách (Task 564, HV14): mỗi lệnh gửi
// version đã đọc và khóa chống trùng do useWriteAction sinh.
import {
  approveOrderDiscount,
  confirmOrder,
  setOrderPending,
  updateOrder,
  type Order,
  type UpdateOrderRequest,
} from "../../api";
import { unwrap } from "../../app/errors";

export type Act =
  | { kind: "approve" | "confirm"; id: string; version: number }
  | { kind: "pending"; id: string; version: number; reason?: "awaiting_customer" }
  | { kind: "update"; id: string; req: UpdateOrderRequest };

export function sendAct(key: string, a: Act): Promise<Order> {
  const headers = { "Idempotency-Key": key };
  const path = { id: a.id };
  switch (a.kind) {
    case "approve":
      return unwrap(approveOrderDiscount({ path, body: { version: a.version }, headers }));
    case "confirm":
      return unwrap(confirmOrder({ path, body: { version: a.version }, headers }));
    case "pending":
      return unwrap(
        setOrderPending({
          path,
          body: { version: a.version, ...(a.reason === undefined ? {} : { reason: a.reason }) },
          headers,
        }),
      );
    case "update":
      return unwrap(updateOrder({ path, body: a.req, headers }));
  }
}
