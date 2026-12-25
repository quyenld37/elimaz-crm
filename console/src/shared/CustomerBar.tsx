// Thanh số đơn thành công và hoàn của khách, như Nhanh. Danh sách khách và màn Đơn hàng cùng một cách tính.
import type { CustomerStats } from "../api";
import { StatusBadge, formatCount } from "./khung";

/** Khách hay hoàn hàng: có đơn hoàn và tỷ lệ hoàn từ 30%. */
export const oftenReturns = (s: CustomerStats) => s.returnedCount > 0 && s.returnRateBp >= 3000;

/** Thanh tỷ lệ nhận, hoàn của một khách, kèm nhãn khi hay hoàn. */
export function CustomerBar({ stats }: { stats: CustomerStats }) {
  const done = stats.deliveredCount;
  const back = stats.returnedCount;
  if (done + back === 0) return <p className="text-xs text-muted-foreground">Khách chưa có đơn nào giao xong.</p>;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        <span className="bg-st-green-dot" style={{ flexGrow: done }} />
        <span className="bg-st-red-dot" style={{ flexGrow: back }} />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="text-st-green-fg tabular-nums">Thành công {formatCount(done)}</span>
        <span className="text-st-red-fg tabular-nums">Hoàn {formatCount(back)}</span>
        {oftenReturns(stats) && <StatusBadge hue="orange">Hay hoàn hàng</StatusBadge>}
      </div>
    </div>
  );
}
