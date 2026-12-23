// Tóm tắt một đơn trong popup: ảnh, khách, sản phẩm, tiền thu, để nhìn là biết đang thao tác đúng đơn.
import type { Order } from "../../api";
import { Money, Thumb, displayPhone, formatCount, thumbSrc } from "../../shared/khung";
import { OrderStatusBadge } from "./orderBits";

export function OrderBrief({ o }: { o: Order }) {
  const [first] = o.items;
  const qty = o.items.reduce((n, i) => n + i.qty, 0);
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex items-center gap-3 p-3">
        <Thumb src={thumbSrc(first?.thumbnail)} className="size-12" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold">{o.shipAddress?.name ?? o.customer?.fullName}</span>
            <span className="text-foreground-mid tabular-nums">{displayPhone(o.shipAddress?.phone ?? "")}</span>
          </div>
          <div className="truncate text-small text-foreground-mid">{first?.name}</div>
          {o.items.length > 1 && (
            <div className="text-xs text-foreground-mid">và {formatCount(o.items.length - 1)} mẫu khác</div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t bg-muted px-3 py-2">
        <OrderStatusBadge o={o} />
        <span className="text-small text-foreground-mid tabular-nums">
          {formatCount(qty)} sản phẩm · Thu khách{" "}
          <Money value={o.codAmount} className="text-sm font-semibold text-foreground" />
        </span>
      </div>
    </div>
  );
}
