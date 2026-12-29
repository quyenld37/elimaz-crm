// Kỳ lọc của danh sách và giờ trên dòng, theo giờ Việt Nam.
import { shortTime } from "../../app/time";

export const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;

export type Range = "7d" | "today" | "yesterday" | "30d" | "all";
export const RANGES: readonly Range[] = ["7d", "today", "yesterday", "30d", "all"];
export const RANGE_TEXT: Readonly<Record<Range, string>> = {
  "7d": "7 ngày qua",
  today: "Hôm nay",
  yesterday: "Hôm qua",
  "30d": "30 ngày qua",
  all: "Mọi ngày",
};

/** 0 giờ (giờ Việt Nam) của ngày cách ngày của `now` `daysAgo` ngày. */
export function vnMidnight(now: number, daysAgo: number): number {
  return Math.floor((now + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS - daysAgo * DAY_MS;
}

export function rangeQuery(r: Range, today: number): { createdFrom?: string; createdTo?: string } {
  const iso = (ms: number) => new Date(ms).toISOString();
  switch (r) {
    case "7d":
      return { createdFrom: iso(today - 6 * DAY_MS) };
    case "today":
      return { createdFrom: iso(today) };
    case "yesterday":
      return { createdFrom: iso(today - DAY_MS), createdTo: iso(today) };
    case "30d":
      return { createdFrom: iso(today - 29 * DAY_MS) };
    case "all":
      return {};
  }
}

/** Giờ trong ngày chỉ ghi giờ; hôm qua ghi "Hôm qua"; ngày khác ghi ngày/tháng. `today` là 0 giờ hôm nay. */
export function listTime(iso: string, today: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  if (t >= today) return shortTime(iso).split(" ")[0] ?? "";
  if (t >= today - DAY_MS) return "Hôm qua";
  return shortTime(iso).split(" ")[1] ?? "";
}

const VN_OFFSET = 7 * 3_600_000;
/** Ngày, giờ Việt Nam ("2026-12-25", "20:00") thành mốc gửi máy chủ; chưa chọn ngày: null. */
export const vnMoment = (day: string, time: string): string | null =>
  day === "" ? null : new Date(Date.parse(`${day}T${time}:00+07:00`)).toISOString();
/** Hai mốc của máy chủ thành ngày, giờ Việt Nam cho ô nhập. */
export function vnSpan(s: { startsAt: string; endsAt: string }) {
  const local = (iso: string) => new Date(Date.parse(iso) + VN_OFFSET).toISOString();
  const [from, to] = [local(s.startsAt), local(s.endsAt)];
  return {
    fromDay: from.slice(0, 10),
    fromTime: from.slice(11, 16),
    toDay: to.slice(0, 10),
    toTime: to.slice(11, 16),
  };
}
