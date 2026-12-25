// Mảnh của màn Đơn hàng mà màn khác hiện lại (Tổng quan: nhãn trạng thái, chi tiết đơn mở tại chỗ). Không màn nào nhập
// từ thư mục màn khác, mà chi tiết đơn quá lớn để dời ra đây, nên màn Đơn đăng ký ở route.tsx của nó, màn cần thì lấy.
import type { ComponentType } from "react";
import type { OrderListItem } from "../../api";

export interface OrderSlots {
  Badge: ComponentType<{ o: OrderListItem }>;
  /** Chi tiết của đơn ?don=…&tab=… trên địa chỉ; không có `don` thì không vẽ gì. `ids`: để sang đơn trước, sau. */
  Peek: ComponentType<{ ids: readonly string[] }>;
}

let slots: OrderSlots | undefined;

export function provideOrderSlots(s: OrderSlots): void {
  slots = s;
}

/** undefined: màn Đơn chưa được nạp (test riêng một màn). */
export function orderSlots(): OrderSlots | undefined {
  return slots;
}
