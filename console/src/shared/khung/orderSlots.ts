// Mảnh của màn Đơn hàng mà màn khác hiện lại (Tổng quan: nhãn trạng thái, chi tiết đơn mở tại chỗ). Không màn nào nhập
// từ thư mục màn khác, mà chi tiết đơn quá lớn để dời ra đây, nên màn Đơn đăng ký ở route.tsx của nó, màn cần thì lấy.
import type { ComponentType, ReactNode } from "react";
import type { OrderListItem, OrderRequestKind } from "../../api";
import type { OrderSeed } from "../newOrder";

/** Ngăn nhớ của một đơn đang soạn ngoài màn Đơn. Form tự cất, tự đọc; nơi giữ chỉ giữ, và chỉ giữ ở bộ nhớ. */
export interface OrderBox {
  content: object | undefined;
}

export type OrderAddress = OrderSeed["address"];

/** Điều đã biết khi lên đơn từ một hội thoại. */
export interface OrderInitial {
  conversationId: string;
  /** Khách của hội thoại: cố định, không đổi được. Không có: hội thoại chưa có hồ sơ khách. */
  customerId: string | undefined;
  name: string;
  /** SĐT của khách, có thể đang che; "": chưa biết. */
  phone: string;
  trafficSourceId: string;
  /** Nhân viên bán hàng. */
  careBy: string;
}

/** Form thêm đơn một cột, đặt trong khung của màn khác. */
export interface OrderFormProps {
  initial: OrderInitial;
  /** Đơn thứ mấy của hội thoại: đổi số là form trống. */
  round: number;
  box: OrderBox;
  /** Đang lưu, kể cả khi form vừa được dựng lại giữa chừng. */
  saving: boolean;
  /** Lỗi của lần lưu cuối; null: không có. */
  failed: unknown;
  /** Bắt đầu lưu; false: lệnh trước chưa xong. */
  onStart: () => boolean;
  onEnd: (failed: unknown) => void;
  onDirty: (dirty: boolean) => void;
  onSaved: (o: { id: string; code: string }) => void;
  /** Không có: người dùng không xem được đơn. */
  onOpenOrder: ((id: string) => void) | undefined;
  /** Vẽ trên các ô địa chỉ. `fill`: điền số nhà, tỉnh, xã; tên giữ nguyên, SĐT chỉ đổi khi có gửi. */
  addressTool: (p: {
    address: OrderAddress;
    fill: (a: Pick<OrderAddress, "line" | "provinceCode" | "wardCode" | "wardName"> & { phone?: string }) => void;
  }) => ReactNode;
}

export interface OrderSlots {
  Badge: ComponentType<{ o: OrderListItem }>;
  /** Chi tiết của đơn ?don=…&tab=… trên địa chỉ; không có `don` thì không vẽ gì. `ids`: để sang đơn trước, sau. */
  Peek: ComponentType<{ ids: readonly string[] }>;
  /** Nút mở thẳng việc phải làm ở đơn của một yêu cầu từ website (hủy, trả hàng, hoàn tiền), kèm hộp của việc đó. */
  Jobs: ComponentType<{ orderId: string; kind: OrderRequestKind }>;
  /** Nơi dùng đặt key theo hội thoại: đổi hội thoại là dựng form khác. */
  Form: ComponentType<OrderFormProps>;
}

let slots: OrderSlots | undefined;

export function provideOrderSlots(s: OrderSlots): void {
  slots = s;
}

/** undefined: màn Đơn chưa được nạp (test riêng một màn). */
export function orderSlots(): OrderSlots | undefined {
  return slots;
}
