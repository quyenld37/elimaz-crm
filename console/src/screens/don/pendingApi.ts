// Chỗ màn Đơn hàng cần mà API chưa có: chờ PQ-5, PQ-6 của module Phân quyền. Phần của Đơn hàng đã nối API thật.
import type { CreateOrderRequest, Order, ShipAddress, UpdateOrderRequest } from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

/**
 * Chi tiết đơn ngoài phạm vi xem nhưng được mở nhờ công tắc "Chi tiết đơn hàng" (PQ-5): readOnly = true, mọi lệnh ghi
 * trên đơn bị 403. Hợp đồng PQ-5 chưa có trường này.
 */
export type ScopedOrder = Order & { readOnly?: boolean };

/** PQ-6 cho bỏ shipAddress.phone khi sửa đơn (giữ số cũ); hợp đồng hiện tại còn bắt buộc. */
export type UpdateOrderPatch = Omit<UpdateOrderRequest, "shipAddress"> & {
  shipAddress?: Omit<ShipAddress, "phone"> & { phone?: string };
};
/**
 * Thân createOrder theo PQ-1, PQ-6: copiedFromOrderId khi copy đơn; SĐT đang che thì bỏ shipAddress.phone, máy chủ lấy
 * số thật. Hợp đồng hiện tại chưa có hai điều này.
 */
export type CreateOrderBody = Omit<CreateOrderRequest, "shipAddress"> & {
  shipAddress?: Omit<ShipAddress, "phone"> & { phone?: string };
  copiedFromOrderId?: string;
  /** SĐT đang che lấy từ một dòng đơn: máy chủ lấy đúng số người nhận của đơn đó. */
  phoneFromOrderId?: string;
};
export const postOrder = (key: string, body: CreateOrderBody) =>
  unwrap(
    client.post<{ 201: Order }>({
      url: "/api/v1/orders",
      body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );

export const patchOrder = (key: string, id: string, body: UpdateOrderPatch) =>
  unwrap(
    client.patch<{ 200: Order }>({
      url: "/api/v1/orders/{id}",
      path: { id },
      body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );
