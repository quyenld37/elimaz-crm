// Mở form Thêm đơn hay một đơn từ màn khác (màn Khách hàng) rồi quay lại đúng chỗ đó.

import type { Address, CustomerListItem } from "../api";
import { displayPhone } from "./khung/format";

/** Tên, địa chỉ điền sẵn cho đơn mới, lấy từ dòng đang mở: người không xem được hồ sơ khách vẫn khỏi gõ lại. */
export interface OrderSeed {
  id: string;
  address: {
    name: string;
    phone: string;
    line: string;
    provinceCode: string;
    wardCode: string;
    wardName?: string;
  };
}

function seedOf(id: string, a: Address | undefined, name: string, phone: string): OrderSeed {
  if (a === undefined)
    return { id, address: { name, phone: displayPhone(phone), line: "", provinceCode: "", wardCode: "" } };
  return {
    id,
    address: {
      name: a.name,
      phone: displayPhone(a.phone),
      line: a.line,
      provinceCode: a.provinceCode ?? "",
      wardCode: a.wardCode ?? "",
      ...(a.wardName === undefined ? {} : { wardName: a.wardName }),
    },
  };
}

export const seedOfCustomer = (
  c: Pick<CustomerListItem, "id" | "fullName" | "phones"> & { defaultAddress?: { address: Address } | undefined },
) => seedOf(c.id, c.defaultAddress?.address, c.fullName, c.phones[0] ?? "");

export const seedOfOrder = (o: {
  customerId: string;
  customerName: string;
  shipPhone?: string | undefined;
  shipAddress?: Address | undefined;
}) => seedOf(o.customerId, o.shipAddress, o.customerName, o.shipPhone ?? "");

// Chỉ trong bộ nhớ: tên, địa chỉ không vào đường link hay lịch sử trình duyệt. Tải lại trang thì form để trống.
let seed: OrderSeed | undefined;
export const rememberSeed = (next: OrderSeed | undefined) => {
  seed = next;
};
export const seedFor = (customerId: string) => (seed?.id === customerId ? seed.address : undefined);

/** Props cho Link. Đường chỉ mang mã khách, không SĐT; `state` báo form đóng thì lùi về (còn sau khi tải lại trang). */
export const newOrderLink = (customerId: string, from?: OrderSeed) => ({
  to: `/don?moi=${customerId}`,
  state: { veLai: true },
  onClick: () => {
    rememberSeed(from);
  },
});

/** Form Thêm đơn đang mở có phải đi từ newOrderLink không. */
export const fromNewOrderLink = (state: unknown): boolean =>
  typeof state === "object" && state !== null && "veLai" in state;

/** Props cho Link mở một đơn từ màn khác; `state` báo popup đơn đóng thì lùi về. */
export const orderLink = (orderId: string) => ({ to: `/don?don=${orderId}`, state: { dongVe: true } });

/** Popup đơn đang mở có phải đi từ orderLink không. */
export const fromOrderLink = (state: unknown): boolean =>
  typeof state === "object" && state !== null && "dongVe" in state;
