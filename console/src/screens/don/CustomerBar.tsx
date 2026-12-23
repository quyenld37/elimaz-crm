// Thanh số đơn thành công và hoàn của khách, như Nhanh.
import type { CustomerStats } from "../../api";
import { StatusBadge, formatCount } from "../../shared/khung";

export function CustomerBar({ stats }: { stats: CustomerStats }) {
  const done = stats.deliveredCount;
  const back = stats.returnedCount;
  if (done + back === 0) return <p className="text-xs text-muted-foreground">Khách chưa có đơn nào giao xong.</p>;
  const risky = back > 0 && stats.returnRateBp >= 3000;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        <span className="bg-st-green-dot" style={{ flexGrow: done }} />
        <span className="bg-st-red-dot" style={{ flexGrow: back }} />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="text-st-green-fg tabular-nums">Thành công {formatCount(done)}</span>
        <span className="text-st-red-fg tabular-nums">Hoàn {formatCount(back)}</span>
        {risky && <StatusBadge hue="orange">Hay hoàn hàng</StatusBadge>}
      </div>
    </div>
  );
}
