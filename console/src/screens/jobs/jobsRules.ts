// Quy tắc hiển thị của màn Việc nền (Task 615): tên nhóm của loại việc, chữ và tông của trạng thái, giờ Việt Nam.
// Loại việc (máy chủ): "event.<consumer>" (xử lý sự kiện), "command.<lệnh>" (gọi ra ngoài), "task.<lịch>" (việc định
// kỳ) — internal/platform/events, commands, schedules.
import type { Job } from "../../api";
import type { Tone } from "../../ui";

const KIND_GROUPS: readonly (readonly [prefix: string, group: string])[] = [
  ["event.", "Xử lý sự kiện"],
  ["command.", "Lệnh gửi ra ngoài"],
  ["task.", "Việc định kỳ"],
];

/** Nhóm tiếng Việt và mã của loại việc; loại không theo quy ước giữ nguyên mã, nhóm "Việc nền". */
export function jobKind(kind: string): { group: string; code: string } {
  for (const [prefix, group] of KIND_GROUPS) {
    if (kind.startsWith(prefix) && kind.length > prefix.length) return { group, code: kind.slice(prefix.length) };
  }
  return { group: "Việc nền", code: kind };
}

export const JOB_STATUSES = ["dead", "in_doubt", "expired"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

const STATUS: Readonly<Record<JobStatus, { text: string; tone: Tone }>> = {
  dead: { text: "Hỏng", tone: "danger" },
  in_doubt: { text: "Không chắc đã gửi", tone: "current" },
  expired: { text: "Đã bỏ", tone: "off" },
};

export const isJobStatus = (s: string): s is JobStatus => JOB_STATUSES.some((x) => x === s);

/** Chữ và tông chip của trạng thái; trạng thái lạ hiện nguyên mã. */
export function jobStatus(status: string): { text: string; tone: Tone } {
  return isJobStatus(status) ? STATUS[status] : { text: status, tone: "off" };
}

const WHEN = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hourCycle: "h23",
});

/** "00:04 30/11/2026" theo giờ Việt Nam; chuỗi không phải thời gian → "—". */
export function whenText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const parts = WHEN.formatToParts(d);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("hour")}:${part("minute")} ${part("day")}/${part("month")}/${part("year")}`;
}

/** Lúc việc vào trạng thái hiện tại (finishedAt); máy chủ chưa có thì lúc tạo. */
export function jobWhen(j: Pick<Job, "createdAt" | "finishedAt">): string {
  return j.finishedAt ?? j.createdAt;
}
