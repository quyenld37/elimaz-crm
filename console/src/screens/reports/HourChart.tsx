// Biểu đồ doanh số theo giờ của Tổng quan (Task 591; mockup ux-2911/man-chinh.html mục 2): đường liền là ngày đang xem
// (dừng ở giờ hiện tại khi là hôm nay), đường đứt là ngày liền trước. SVG thuần, không thư viện biểu đồ. Số do máy chủ
// trả (byHour, previous.byHour); màn chỉ vẽ.
import { useLayoutEffect, useRef, useState } from "react";
import type { SalesDashboardHourRow } from "../../api";
import { vnd } from "./format";

/** Bề ngang vẽ mặc định (chưa đo được khung, vd trong test); khi đo được thì vẽ đúng bề ngang khung, chữ giữ cỡ 12. */
const W_DEFAULT = 600;
const W_MIN = 320;
const H = 170;
const X0 = 40;
/** Lề phải của trục giờ (để nhãn "23h" không bị cắt). */
const X_PAD = 20;
const Y_TOP = 20;
const Y_BASE = 150;

export interface HourChartProps {
  rows: readonly SalesDashboardHourRow[];
  previous?: readonly SalesDashboardHourRow[] | undefined;
  /** Giờ cuối được vẽ của ngày đang xem (hôm nay: giờ hiện tại; ngày đã qua: 23). */
  upTo: number;
  /** Tên hai đường: "hôm nay" / "hôm qua", hay "ngày này" / "ngày trước". */
  labels: { cur: string; prev: string };
}

const goods = (r: SalesDashboardHourRow | undefined) => r?.active.goodsAmount ?? 0;
const at = (rows: readonly SalesDashboardHourRow[], h: number) => goods(rows.find((r) => r.hour === h));
const xOf = (w: number) => (h: number) => X0 + (h * (w - X_PAD - X0)) / 23;

/** Bề ngang của khung biểu đồ, theo dõi khi đổi cỡ cửa sổ (biểu đồ rộng hết thẻ, không co giữa khung). */
export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(W_DEFAULT);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || typeof ResizeObserver === "undefined") return undefined;
    const measure = () => {
      const cw = Math.round(el.clientWidth);
      if (cw > 0) setW(Math.max(W_MIN, cw));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, []);
  return { ref, w };
}

/** Nhãn trục: 600k, 1,2tr. */
export function shortMoney(v: number): string {
  if (v >= 1_000_000) return `${String(Math.round(v / 100_000) / 10).replace(".", ",")}tr`;
  return `${String(Math.round(v / 1000))}k`;
}

/** Trần trục dọc: làm tròn lên bội của 100k (tối thiểu 100k) để đường không chạm đỉnh. */
function ceiling(max: number): number {
  return Math.max(100_000, Math.ceil(max / 100_000) * 100_000);
}

export function HourChart({ rows, previous, upTo, labels }: HourChartProps) {
  const { ref, w: W } = useWidth();
  const x = xOf(W);
  const last = Math.min(23, Math.max(0, Math.trunc(upTo)));
  const curHours = Array.from({ length: last + 1 }, (_, h) => h);
  const prevHours = Array.from({ length: 24 }, (_, h) => h);
  const top = ceiling(
    Math.max(
      ...curHours.map((h) => at(rows, h)),
      ...(previous === undefined ? [0] : prevHours.map((h) => at(previous, h))),
    ),
  );
  const y = (v: number) => Y_BASE - (v * (Y_BASE - Y_TOP)) / top;
  const line = (hs: number[], src: readonly SalesDashboardHourRow[]) =>
    hs.map((h) => `${x(h).toFixed(1)},${y(at(src, h)).toFixed(1)}`).join(" ");

  const total = curHours.reduce((s, h) => s + at(rows, h), 0);
  const prevTotal = previous === undefined ? 0 : prevHours.reduce((s, h) => s + at(previous, h), 0);
  const peak = curHours.reduce((best, h) => (at(rows, h) > at(rows, best) ? h : best), 0);
  const label =
    `Biểu đồ doanh số theo giờ: ${labels.cur} ${vnd(total)}${last < 23 ? ` (đến ${String(last)}h)` : ""}` +
    (previous === undefined ? "" : `, ${labels.prev} ${vnd(prevTotal)}`) +
    (total > 0 ? `; giờ cao nhất ${labels.cur} ${String(peak)}h` : "");
  const grid = [0, 1, 2, 3].map((i) => (top * i) / 3);

  return (
    <div className="hour-chart stack-sm" ref={ref}>
      <div className="row-between">
        <h3>Doanh số theo giờ</h3>
        <span className="xs muted">
          <span>— {labels.cur}</span>
          {previous !== undefined && <span> &nbsp;┄ {labels.prev}</span>}
        </span>
      </div>
      <svg viewBox={`0 0 ${String(W)} ${String(H)}`} width="100%" height={H} role="img" aria-label={label}>
        <g stroke="var(--rule)" strokeWidth="1">
          {grid.map((v) => (
            <line key={v} x1={X0 - 10} y1={y(v)} x2={W} y2={y(v)} />
          ))}
        </g>
        <g fontSize="12" fill="var(--muted)" fontFamily="sans-serif">
          {grid.map((v) => (
            <text key={v} x="0" y={y(v) - 3}>
              {v === 0 ? "0" : shortMoney(v)}
            </text>
          ))}
          {[0, 6, 12, 18, 23].map((h) => (
            <text key={h} x={x(h)} y={H - 4} textAnchor="middle">
              {`${String(h)}h`}
            </text>
          ))}
        </g>
        {previous !== undefined && (
          <polyline
            data-series="previous"
            fill="none"
            stroke="var(--edge)"
            strokeWidth="1.6"
            strokeDasharray="4 4"
            points={line(prevHours, previous)}
          />
        )}
        <polyline
          data-series="today"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.6"
          points={line(curHours, rows)}
        />
        <circle cx={x(last)} cy={y(at(rows, last))} r="5" fill="var(--accent)" />
      </svg>
    </div>
  );
}
