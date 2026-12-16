// Lịch chọn ngày của ô ngày (thay lịch gốc của trình duyệt, chủ shop 12/12: lịch gốc xấu, khác nhau mỗi máy). Tháng
// năm + ‹ ›, hàng T2–CN, hôm nay có viền, ngày chọn nền Chàm, ngày ngoài min/max mờ không bấm được, nút Hôm nay / Xóa.
// Phím: mũi tên đổi ngày (sang tháng khi cần), PageUp/PageDown đổi tháng, Enter chọn, Esc đóng. Giá trị "YYYY-MM-DD".
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "./cn";

const PLAIN =
  "cursor-pointer border-0 bg-transparent [font:inherit] text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";
const NAV = cn("ui-cal-nav size-8 rounded-r text-lg hover:bg-surface-strong", PLAIN);
const LINK = cn(
  "ui-cal-link rounded-r px-1.5 py-1 text-small font-medium text-primary-deep disabled:cursor-default disabled:text-muted-foreground",
  PLAIN,
);

const WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

const iso = (y: number, m: number, d: number) =>
  `${String(y)}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Ngày hôm nay theo giờ Việt Nam, "YYYY-MM-DD". */
export function todayIso(now: Date = new Date()): string {
  const vn = new Date(now.getTime() + 7 * 3_600_000);
  return iso(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate());
}

/** Cộng `days` ngày vào "YYYY-MM-DD". */
export function addDays(day: string, days: number): string {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return iso(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
}

/** 42 ô (6 tuần) của tháng `y`-`m` (m từ 0), bắt đầu từ thứ Hai. */
export function monthGrid(y: number, m: number): string[] {
  const first = new Date(Date.UTC(y, m, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const start = iso(y, m, 1);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i - lead));
}

export interface CalendarProps {
  value: string;
  min?: string | undefined;
  max?: string | undefined;
  onPick: (day: string) => void;
  onClose: () => void;
}

export function Calendar({ value, min, max, onPick, onClose }: CalendarProps) {
  const today = todayIso();
  const [focus, setFocus] = useState(value !== "" ? value : today);
  const [y = 0, m = 1] = focus.split("-").map(Number);
  const grid = monthGrid(y, m - 1);
  const outOfRange = (d: string) =>
    (min !== undefined && min !== "" && d < min) || (max !== undefined && max !== "" && d > max);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLButtonElement>(`button[data-day="${focus}"]`)?.focus();
  }, [focus]);
  const shiftMonth = (n: number) => {
    const t = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    const d = Math.min(Number(focus.slice(8)), last);
    setFocus(iso(t.getUTCFullYear(), t.getUTCMonth(), d));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const s = step[e.key];
    if (s !== undefined) {
      e.preventDefault();
      setFocus(addDays(focus, s));
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      shiftMonth(e.key === "PageUp" ? -1 : 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };
  return (
    <div
      ref={root}
      className="ui-cal grid w-72 max-w-[calc(100vw-16px)] gap-2 rounded-box border border-rule bg-paper p-3 font-body text-base text-ink shadow-pop"
      role="dialog"
      aria-label="Chọn ngày"
      onKeyDown={onKey}
    >
      <div className="ui-cal-h flex items-center justify-between">
        <button
          type="button"
          className={NAV}
          aria-label="Tháng trước"
          onClick={() => {
            shiftMonth(-1);
          }}
        >
          ‹
        </button>
        <b className="font-semibold text-title" aria-live="polite">{`Tháng ${String(m)}, ${String(y)}`}</b>
        <button
          type="button"
          className={NAV}
          aria-label="Tháng sau"
          onClick={() => {
            shiftMonth(1);
          }}
        >
          ›
        </button>
      </div>
      <div className="ui-cal-g grid grid-cols-7 gap-0.5" role="grid">
        {WEEKDAYS.map((w) => (
          <span
            key={w}
            className="ui-cal-wd py-1 text-center text-xs font-semibold text-muted-foreground"
            role="columnheader"
          >
            {w}
          </span>
        ))}
        {grid.map((d) => {
          const other = d.slice(5, 7) !== String(m).padStart(2, "0");
          const cls = cn(
            "ui-cal-d h-8.5 rounded-r text-small tabular-nums max-md:h-11 enabled:hover:bg-primary-soft disabled:cursor-not-allowed disabled:text-rule",
            PLAIN,
            other && "is-other text-muted-foreground",
            d === today && "is-today ring-1 ring-primary ring-inset",
            d === value && "is-on bg-primary font-semibold text-paper enabled:hover:bg-primary",
          );
          return (
            <button
              key={d}
              type="button"
              data-day={d}
              className={cls}
              tabIndex={d === focus ? 0 : -1}
              disabled={outOfRange(d)}
              aria-pressed={d === value}
              aria-label={`${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`}
              onClick={() => {
                onPick(d);
              }}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
      <div className="ui-cal-f flex justify-between border-t border-rule pt-2">
        <button
          type="button"
          className={LINK}
          onClick={() => {
            onPick("");
          }}
        >
          Xóa
        </button>
        <button
          type="button"
          className={LINK}
          disabled={outOfRange(today)}
          onClick={() => {
            onPick(today);
          }}
        >
          Hôm nay
        </button>
      </div>
    </div>
  );
}
