// Nhãn trạng thái (DESIGN.md mục 1): mỗi trạng thái của máy chủ một sắc, chọn ở bảng dưới, không màn nào tự chọn màu.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { OrderLabel, ReturnStatus, ShipmentStatus } from "../../api";
import { Badge } from "@/components/ui/badge";
import { cn } from "cn";

export type Hue = "gray" | "blue" | "violet" | "amber" | "fuchsia" | "orange" | "sky" | "teal" | "green" | "red";

const HUE_CLASS: Record<Hue, string> = {
  gray: "bg-st-gray-bg text-st-gray-fg [&>[data-dot]]:bg-st-gray-dot",
  blue: "bg-st-blue-bg text-st-blue-fg [&>[data-dot]]:bg-st-blue-dot",
  violet: "bg-st-violet-bg text-st-violet-fg [&>[data-dot]]:bg-st-violet-dot",
  amber: "bg-st-amber-bg text-st-amber-fg [&>[data-dot]]:bg-st-amber-dot",
  fuchsia: "bg-st-fuchsia-bg text-st-fuchsia-fg [&>[data-dot]]:bg-st-fuchsia-dot",
  orange: "bg-st-orange-bg text-st-orange-fg [&>[data-dot]]:bg-st-orange-dot",
  sky: "bg-st-sky-bg text-st-sky-fg [&>[data-dot]]:bg-st-sky-dot",
  teal: "bg-st-teal-bg text-st-teal-fg [&>[data-dot]]:bg-st-teal-dot",
  green: "bg-st-green-bg text-st-green-fg [&>[data-dot]]:bg-st-green-dot",
  red: "bg-st-red-bg text-st-red-fg [&>[data-dot]]:bg-st-red-dot",
};

export const ORDER_HUE: Readonly<Record<OrderLabel, Hue>> = {
  draft: "gray",
  new: "blue",
  awaiting_payment: "blue",
  awaiting_discount_approval: "amber",
  awaiting_customer: "fuchsia",
  out_of_stock: "orange",
  confirmed: "sky",
  packing: "sky",
  packed: "sky",
  sending: "teal",
  awaiting_pickup: "teal",
  shipping: "teal",
  delivery_failed: "red",
  returning: "red",
  cancel_requested: "orange",
  cancelled: "gray",
  delivered: "green",
  returned: "red",
};

export const SHIPMENT_HUE: Readonly<Record<ShipmentStatus, Hue>> = {
  creating: "gray",
  awaiting_pickup: "teal",
  shipping: "teal",
  delivery_failed: "red",
  delivered: "green",
  returning: "red",
  returned: "red",
  cancel_requested: "orange",
  cancelled: "gray",
};

export const RETURN_HUE: Readonly<Record<ReturnStatus, Hue>> = {
  requested: "amber",
  received: "sky",
  restocked: "green",
  closed: "gray",
  cancelled: "gray",
};

/** Chương trình coupon, theo tab chứa nó. */
export const PROGRAM_HUE: Readonly<Record<"running" | "upcoming" | "disabled" | "ended", Hue>> = {
  running: "green",
  upcoming: "sky",
  disabled: "gray",
  ended: "gray",
};
/** Chiến dịch giảm giá. */
export const CAMPAIGN_HUE: Readonly<Record<"draft" | "paused" | "scheduled" | "active" | "ended", Hue>> = {
  draft: "gray",
  paused: "amber",
  scheduled: "sky",
  active: "green",
  ended: "gray",
};
/** Đợt flash sale. */
export const FLASH_HUE: Readonly<Record<"draft" | "scheduled" | "open" | "closed", Hue>> = {
  draft: "gray",
  scheduled: "sky",
  open: "green",
  closed: "gray",
};
/** Quà sinh nhật của một khách. */
export const GIFT_HUE: Readonly<
  Record<"manual" | "due" | "unconfirmed" | "given" | "waiting" | "used" | "expired" | "stopped", Hue>
> = {
  manual: "red",
  due: "amber",
  unconfirmed: "gray",
  given: "sky",
  waiting: "gray",
  used: "green",
  expired: "gray",
  stopped: "gray",
};
/** Từng mã trong một đợt coupon. */
export const CODE_HUE: Readonly<Record<"new" | "used" | "cancelled" | "given", Hue>> = {
  new: "violet",
  used: "green",
  cancelled: "gray",
  given: "sky",
};

export function StatusBadge({
  hue,
  children,
  className,
  icon: Icon,
  end,
}: {
  hue: Hue;
  children: ReactNode;
  className?: string;
  /** Biểu tượng thay cho chấm tròn. */
  icon?: LucideIcon;
  /** Đứng sau chữ, như dấu x để gỡ. */
  end?: ReactNode;
}) {
  return (
    <Badge className={cn("h-6 gap-1.5 rounded-full px-2.5 text-xs font-semibold", HUE_CLASS[hue], className)}>
      {Icon === undefined ? (
        <span data-dot aria-hidden className="size-1.5 shrink-0 rounded-full" />
      ) : (
        <Icon aria-hidden />
      )}
      <span className="truncate">{children}</span>
      {end}
    </Badge>
  );
}
