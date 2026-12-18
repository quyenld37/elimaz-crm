// Nhãn trạng thái của giao diện mới (Task 716): Badge của shadcn, màu Radix theo 8 sắc. Mỗi trạng thái của máy chủ một
// sắc, chọn ở bảng dưới (không màn nào tự chọn màu). Bảng là Record theo kiểu máy chủ: thêm trạng thái mới ở hợp đồng thì
// tsc báo thiếu dòng. Lô 1 có đơn và vận đơn; lĩnh vực khác thêm khi chuyển module ở bước 4. Màu chờ chủ shop duyệt ảnh.
import type { ReactNode } from "react";
import type { OrderLabel, ShipmentStatus } from "../../api";
import { Badge } from "@/components/ui/badge";
import { cn } from "cn";

export type Hue = "gray" | "blue" | "amber" | "green" | "red" | "violet" | "orange" | "cyan";

export const HUES: readonly Hue[] = ["gray", "blue", "amber", "green", "red", "violet", "orange", "cyan"];

const HUE_CLASS: Record<Hue, string> = {
  gray: "border-st-gray-line bg-st-gray-bg text-st-gray-fg",
  blue: "border-st-blue-line bg-st-blue-bg text-st-blue-fg",
  amber: "border-st-amber-line bg-st-amber-bg text-st-amber-fg",
  green: "border-st-green-line bg-st-green-bg text-st-green-fg",
  red: "border-st-red-line bg-st-red-bg text-st-red-fg",
  violet: "border-st-violet-line bg-st-violet-bg text-st-violet-fg",
  orange: "border-st-orange-line bg-st-orange-bg text-st-orange-fg",
  cyan: "border-st-cyan-line bg-st-cyan-bg text-st-cyan-fg",
};

/**
 * Sắc theo nghĩa: vàng = chờ mình làm; đỏ = phải xử lý ngay; xanh dương = đang chạy bình thường; tím = đang ở kho;
 * xanh ngọc = đang ở hãng; xanh lá = xong tốt; cam = hàng đi ngược (hoàn); xám = nháp, đã hủy, đã đóng.
 */
export const ORDER_HUE: Readonly<Record<OrderLabel, Hue>> = {
  draft: "gray",
  new: "amber",
  awaiting_discount_approval: "red",
  awaiting_customer: "amber",
  out_of_stock: "red",
  confirmed: "blue",
  packing: "violet",
  packed: "violet",
  sending: "cyan",
  awaiting_pickup: "cyan",
  shipping: "blue",
  delivery_failed: "red",
  returning: "orange",
  cancel_requested: "orange",
  cancelled: "gray",
  delivered: "green",
  returned: "gray",
};

export const SHIPMENT_HUE: Readonly<Record<ShipmentStatus, Hue>> = {
  creating: "gray",
  awaiting_pickup: "cyan",
  shipping: "blue",
  delivery_failed: "red",
  delivered: "green",
  returning: "orange",
  returned: "gray",
  cancel_requested: "orange",
  cancelled: "gray",
};

/** Nhãn trạng thái một dòng, không bao giờ xuống dòng hay bị bóp. */
export function StatusBadge({ hue, children, className }: { hue: Hue; children: ReactNode; className?: string }) {
  return (
    <Badge
      variant="outline"
      data-hue={hue}
      data-so="nhan"
      className={cn("h-6 shrink-0 rounded-sm px-2 text-xs font-medium whitespace-nowrap", HUE_CLASS[hue], className)}
    >
      {children}
    </Badge>
  );
}
