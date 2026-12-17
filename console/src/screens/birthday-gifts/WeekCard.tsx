// Khối "7 ngày tới" của màn Quà sinh nhật (mockup ux-1612 chốt 16/12): lịch tuần từ hôm nay, số dưới ngày là số khách
// sinh nhật ngày đó; bấm một ngày hiện khách và mã ngay dưới lịch. Số đếm từ listBirthdayCustomers lọc theo tháng (một
// hoặc hai tháng tuần này chạm), đọc hết các trang theo con trỏ (còn nextCursor thì chưa coi là đủ).
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { listBirthdayCustomers, type BirthdayCustomer } from "../../api";
import { unwrap } from "../../app/errors";
import { Button, cn, ShadButton, StatusChip, Card } from "../../ui";
import { ErrorBox, Who } from "./BirthdayParts";
import { birthdayKey } from "./birthdayData";
import { maskPhone, stateChip } from "./birthdayRules";

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;
const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const PAGE = 200;
/** Trần số trang đọc mỗi tháng (200 × 20 = 4.000 khách một tháng sinh). */
const MAX_PAGES = 20;

export interface WeekDay {
  /** Số ngày tính từ hôm nay (0–6), khớp birthdayIn của máy chủ. */
  offset: number;
  weekday: string;
  day: number;
  month: number;
}

/** Bảy ngày từ hôm nay theo giờ Việt Nam. */
export function weekDays(now: number): WeekDay[] {
  return Array.from({ length: 7 }, (_, offset) => {
    const d = new Date(now + VN_OFFSET_MS + offset * DAY_MS);
    return { offset, weekday: WEEKDAY[d.getUTCDay()] ?? "", day: d.getUTCDate(), month: d.getUTCMonth() + 1 };
  });
}

/** Khách sinh nhật của một tháng; `full` false khi chạm trần trang mà máy chủ còn trang sau. */
async function monthCustomers(month: number): Promise<{ items: BirthdayCustomer[]; full: boolean }> {
  const items: BirthdayCustomer[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const p = await unwrap(
      listBirthdayCustomers({ query: { month, limit: PAGE, ...(cursor === undefined ? {} : { cursor }) } }),
    );
    items.push(...p.items);
    cursor = p.nextCursor;
    if (cursor === undefined) return { items, full: true };
  }
  return { items, full: false };
}

export function WeekCard({ enabled, onAll }: { enabled: boolean; onAll: () => void }) {
  const [now] = useState(() => Date.now());
  const days = weekDays(now);
  const months = [...new Set(days.map((d) => d.month))];
  const [open, setOpen] = useState<number | null>(null);
  const list = useQuery({
    queryKey: birthdayKey("week", months),
    queryFn: async () => {
      const parts = await Promise.all(months.map(monthCustomers));
      return { items: parts.flatMap((p) => p.items), full: parts.every((p) => p.full) };
    },
  });
  const on = (d: WeekDay) =>
    (list.data?.items ?? []).filter((c) => c.birthdayIn === d.offset && c.day === d.day && c.month === d.month);
  const picked = open === null ? undefined : days[open];
  const shown = picked === undefined ? [] : on(picked);

  return (
    <Card as="section" className="bg-card" aria-labelledby="bg-week-h" data-testid="bg-week">
      <div className="row-between">
        <h2 id="bg-week-h">7 ngày tới</h2>
        <Button size="sm" variant="text" onClick={onAll}>
          Tất cả khách
        </Button>
      </div>
      {list.isError ? (
        <ErrorBox error={list.error} />
      ) : (
        <div className="stack-sm">
          <div className="bg-days" role="group" aria-label="Sinh nhật 7 ngày tới">
            {days.map((d) => {
              const n = list.data === undefined ? undefined : on(d).length;
              const label = `${d.weekday} ${String(d.day)}/${String(d.month)}: ${n === undefined ? "đang tải" : `${String(n)} khách`}`;
              return (
                <ShadButton
                  variant="ghost"
                  key={d.offset}
                  type="button"
                  className={cn(
                    "inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent",
                    `bg-day${n !== undefined && n > 0 ? " bg-day-on" : ""}`,
                  )}
                  aria-label={label}
                  aria-pressed={open === d.offset}
                  disabled={n === undefined || n === 0}
                  onClick={() => {
                    setOpen(open === d.offset ? null : d.offset);
                  }}
                >
                  <span>{d.weekday}</span>
                  <b className="num">{d.day}</b>
                  <span className="num">{n === undefined ? "…" : n === 0 ? "–" : String(n)}</span>
                </ShadButton>
              );
            })}
          </div>
          {list.data?.full === false && (
            <p className="small muted">
              Tháng này quá nhiều khách sinh nhật: số dưới ngày có thể thiếu, xem đủ ở Tất cả khách.
            </p>
          )}
          {picked === undefined ? (
            <p className="small muted">Số dưới ngày là số khách sinh nhật. Bấm một ngày để xem khách và mã.</p>
          ) : (
            <ul className="bg-daylist" aria-label={`Khách sinh nhật ${String(picked.day)}/${String(picked.month)}`}>
              {shown.map((c) => {
                const chip = stateChip(c.state, enabled);
                return (
                  <li key={c.customerId}>
                    <Who name={c.fullName} phone={maskPhone(c.phone)} />
                    <span className="bg-daylist-r">
                      {c.code !== undefined && <span className="code">{c.code}</span>}
                      <StatusChip tone={chip.tone}>{chip.label}</StatusChip>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
