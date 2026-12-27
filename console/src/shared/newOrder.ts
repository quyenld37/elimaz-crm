// Mở form Thêm đơn hay một đơn từ màn khác (màn Khách hàng) rồi quay lại đúng chỗ đó.

import type { Address, CustomerListItem, OldArea } from "../api";
import { displayPhone } from "./khung/format";
import { isMasked } from "./phone";

/** Tên, địa chỉ điền sẵn cho đơn mới, lấy từ dòng đang mở: người không xem được hồ sơ khách vẫn khỏi gõ lại. */
export interface OrderSeed {
  /** Mã khách. */
  id: string;
  /** Lấy từ dòng đơn: SĐT đang che là số người nhận của đơn này (createOrder.phoneFromOrderId). */
  phoneFromOrderId?: string;
  address: {
    name: string;
    phone: string;
    line: string;
    provinceCode: string;
    wardCode: string;
    wardName?: string;
    oldArea?: OldArea | undefined;
  };
}

/** Địa chỉ đã lưu thành ô nhập của form đơn; SĐT dạng đọc được. */
export function addressFields(a: Address): OrderSeed["address"] {
  return {
    name: a.name,
    phone: displayPhone(a.phone),
    line: a.line,
    provinceCode: a.provinceCode ?? "",
    wardCode: a.wardCode ?? "",
    ...(a.wardName === undefined ? {} : { wardName: a.wardName }),
    ...(a.oldArea === undefined ? {} : { oldArea: a.oldArea }),
  };
}

function seedOf(id: string, a: Address | undefined, name: string, phone: string): OrderSeed {
  if (a === undefined)
    return { id, address: { name, phone: displayPhone(phone), line: "", provinceCode: "", wardCode: "" } };
  return { id, address: addressFields(a) };
}

/** SĐT của khách không có địa chỉ: nhiều số đang che thì không biết máy chủ lấy số nào → để trống, bắt nhập. */
export function customerPhone(phones: readonly string[]): string {
  const [first = ""] = phones;
  return phones.length > 1 && isMasked(first) ? "" : first;
}

// defaultAddress của danh sách: địa chỉ mặc định, không có thì địa chỉ thêm gần nhất; đúng thứ tự máy chủ lấy SĐT.
export const seedOfCustomer = (
  c: Pick<CustomerListItem, "id" | "fullName" | "phones"> & { defaultAddress?: { address: Address } | undefined },
) => seedOf(c.id, c.defaultAddress?.address, c.fullName, customerPhone(c.phones));

export const seedOfOrder = (o: {
  id: string;
  customerId: string;
  customerName: string;
  shipPhone?: string | undefined;
  shipAddress?: Address | undefined;
}): OrderSeed => ({
  ...seedOf(o.customerId, o.shipAddress, o.customerName, o.shipPhone ?? ""),
  phoneFromOrderId: o.id,
});

// Chỉ trong bộ nhớ: tên, địa chỉ không vào đường link hay lịch sử trình duyệt. Tải lại trang thì form để trống.
let seed: OrderSeed | undefined;
export const rememberSeed = (next: OrderSeed | undefined) => {
  seed = next;
};
export const seedFor = (customerId: string) => (seed?.id === customerId ? seed : undefined);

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
