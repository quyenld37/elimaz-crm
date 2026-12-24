// Luật tính của Tổng quan (plan docs/plan/tong-quan.md việc 1). Không phụ thuộc React để test được.

export type BlockKey = "channels" | "chart" | "orders" | "latest" | "top" | "stock";

/** Quyền của API mà mỗi khối gọi; thứ tự ở đây là thứ tự khối trả về. */
const BLOCK_PERMISSION: readonly (readonly [BlockKey, string])[] = [
  ["channels", "report.sales.read"],
  ["chart", "report.sales.read"],
  ["orders", "order.read"],
  ["latest", "order.read"],
  ["top", "report.sales.read"],
  ["stock", "report.inventory.read"],
];

/** Khối không có trong danh sách thì không render, nên cũng không gửi request. */
export function visibleBlocks(can: (permission: string) => boolean): BlockKey[] {
  return BLOCK_PERMISSION.filter(([, p]) => can(p)).map(([key]) => key);
}

/** % so kỳ trước; kỳ trước bằng 0 thì không có. */
export function changePct(now: number, prev: number): number | null {
  return prev === 0 ? null : ((now - prev) / prev) * 100;
}

/** Tỷ trọng %; tổng bằng 0 thì không có. */
export function share(part: number, total: number): number | null {
  return total === 0 ? null : (part / total) * 100;
}

/** Giá trị trung bình một đơn, làm tròn đến đồng; 0 đơn thì không có. */
export function averageOrder(revenue: number, orders: number): number | null {
  return orders === 0 ? null : Math.round(revenue / orders);
}

const ONE_DECIMAL = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

/** 12.54 → "12,5". */
export function oneDecimal(n: number): string {
  return ONE_DECIMAL.format(n);
}
