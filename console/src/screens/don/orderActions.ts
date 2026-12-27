// Lệnh ghi của một đơn dùng chung cho chi tiết đơn và thao tác nhiều đơn ở danh sách: mỗi lệnh gửi
// version đã đọc và khóa chống trùng do useWriteAction sinh.
import {
  confirmOrder,
  reopenOrder,
  setOrderPending,
  type Order,
  updateOrder,
  type UpdateOrderRequest,
} from "../../api";
import { unwrap } from "../../app/errors";
import { isConflict, failToast as toastFail } from "../../shared/khung";

export type Act =
  | { kind: "confirm"; id: string; version: number }
  | { kind: "pending"; id: string; version: number; reason?: "awaiting_customer" | "out_of_stock" }
  /** dropCoupon: bỏ mã giảm giá cũ (mã hết hạn hoặc hết lượt). */
  | { kind: "reopen"; id: string; version: number; dropCoupon?: boolean }
  | { kind: "update"; id: string; req: UpdateOrderRequest };

export function sendAct(key: string, a: Act): Promise<Order> {
  const headers = { "Idempotency-Key": key };
  const path = { id: a.id };
  switch (a.kind) {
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
    case "reopen":
      return unwrap(
        reopenOrder({
          path,
          body: { version: a.version, ...(a.dropCoupon === true ? { dropCoupon: true } : {}) },
          headers,
        }),
      );
    case "update":
      return unwrap(updateOrder({ path: { id: a.id }, body: a.req, headers: { "Idempotency-Key": key } }));
  }
}

export const TEXT_CONFLICT = "Đơn vừa đổi ở chỗ khác. Đã tải bản mới, xem lại rồi bấm lại.";

/** Như failToast của khung; đơn vừa đổi ở chỗ khác có câu riêng. */
export function failToast(title: string, why: unknown) {
  toastFail(title, isConflict(why) ? TEXT_CONFLICT : why);
}
