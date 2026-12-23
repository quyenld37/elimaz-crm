// Mảnh hiện của một đơn, dùng ở cả danh sách và chi tiết: nhãn trạng thái, nhãn thanh toán.
import type { OrderLabel } from "../../api";
import { ORDER_HUE, StatusBadge, type Hue } from "../../shared/khung";
import { chipText } from "./labels";

type ChipInput = Omit<Parameters<typeof chipText>[0], "label"> & { label?: OrderLabel | undefined };

// Đơn mới đã có người nhận: đang gọi khách, nên là sắc "cần chú ý" chứ không còn là "vừa vào".
export const orderHue = (o: ChipInput): Hue =>
  (o.label ?? "new") === "new" && o.careBy !== undefined ? "amber" : ORDER_HUE[o.label ?? "new"];

export function OrderStatusBadge({ o }: { o: ChipInput }) {
  return <StatusBadge hue={orderHue(o)}>{chipText({ ...o, label: o.label ?? "new" })}</StatusBadge>;
}

/** Thanh toán là nhãn riêng, không gộp với trạng thái đơn. */
export function PayBadge({ grandTotal, codAmount }: { grandTotal: number; codAmount: number }) {
  if (codAmount === 0 && grandTotal > 0) return <StatusBadge hue="green">Đã trả đủ</StatusBadge>;
  if (codAmount < grandTotal) return <StatusBadge hue="sky">Đã cọc</StatusBadge>;
  return <StatusBadge hue="gray">COD</StatusBadge>;
}
