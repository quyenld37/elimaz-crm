// Chữ và luật của màn Chăm sóc khách (docs/plan/cham-soc-khach.md). Chỉ tính toán: máy chủ giả (qa/fakeChamSoc.ts) dùng
// chung nên không nhập component ở đây.
import type {
  CareContact,
  CareKind,
  CareMethod,
  CareReason,
  CareResultRequest,
  CareRuleKey,
  CareTask,
} from "../../../api";

const DAY = 86_400_000;
const VN = 7 * 3_600_000;
/** 0 giờ (giờ Việt Nam) của ngày cách ngày của `now` `days` ngày. */
export const vnDay = (now: number, days = 0) => (Math.floor((now + VN) / DAY) + days) * DAY - VN;
/** Hết ngày: hạn của việc chỉ hẹn theo ngày. */
export const vnDayEnd = (now: number, days = 0) => vnDay(now, days + 1) - 60_000;

export const KIND_TEXT: Readonly<Record<CareKind, string>> = {
  ask: "Hỏi thăm sau nhận",
  returned: "Sau đơn hoàn",
  unhappy: "Xử lý không hài lòng",
  second: "Mời mua lần 2",
  winback: "Kéo khách quay lại",
  vip: "VIP lâu chưa mua",
  sell: "Mời mua thêm",
  other: "Việc khác",
};
export const KINDS: readonly CareKind[] = ["unhappy", "returned", "ask", "second", "winback", "vip", "sell", "other"];
/** Loại việc nhân viên tự thêm được. */
export const ADD_KINDS: readonly CareKind[] = ["ask", "unhappy", "sell", "other"];

export const CONTACT_TEXT: Readonly<Record<CareContact, string>> = {
  reached: "Gặp được",
  no_answer: "Không nghe máy",
  callback: "Hẹn lại",
  wrong_number: "Sai số",
  declined: "Không muốn liên hệ",
};
/** Chữ của kết quả theo hình thức: nhắn tin thì không có "nghe máy". */
export const contactText = (c: CareContact, m: CareMethod) =>
  c === "no_answer" && m !== "call" ? "Không trả lời" : CONTACT_TEXT[c];
export const CONTACTS: readonly CareContact[] = ["reached", "no_answer", "callback", "wrong_number", "declined"];

export const METHOD_TEXT: Readonly<Record<CareMethod, string>> = {
  call: "Gọi điện",
  message: "Nhắn tin",
  visit: "Gặp tại shop",
};
export const METHODS: readonly CareMethod[] = ["call", "message", "visit"];

/** Không nghe máy thì tự hẹn lại từng này lần rồi đóng. */
export const MAX_RETRY = 2;

export type CareGroup = "overdue" | "today" | "week";
export const GROUPS: readonly CareGroup[] = ["overdue", "today", "week"];
export const GROUP_TEXT: Readonly<Record<CareGroup, string>> = {
  overdue: "Quá hạn",
  today: "Hôm nay",
  week: "7 ngày tới",
};

/** Nhóm của việc; undefined: còn hơn 7 ngày nữa, chưa hiện. */
export function groupOf(t: Pick<CareTask, "dueAt">, now: number): CareGroup | undefined {
  const due = Date.parse(t.dueAt);
  if (due < now) return "overdue";
  if (due < vnDay(now, 1)) return "today";
  return due < vnDay(now, 8) ? "week" : undefined;
}

const rank = (k: CareKind) => (k === "unhappy" ? 0 : k === "returned" ? 1 : 2);

/** Quá hạn, Hôm nay, 7 ngày tới; trong nhóm: không hài lòng, đơn hoàn, rồi hạn gần nhất. */
export function sortTasks<T extends Pick<CareTask, "dueAt" | "kind">>(tasks: readonly T[], now: number): T[] {
  return tasks
    .flatMap((t) => {
      const g = groupOf(t, now);
      return g === undefined ? [] : [{ t, g: GROUPS.indexOf(g) }];
    })
    .sort((a, b) => a.g - b.g || rank(a.t.kind) - rank(b.t.kind) || Date.parse(a.t.dueAt) - Date.parse(b.t.dueAt))
    .map((x) => x.t);
}

const two = (n: number) => String(n).padStart(2, "0");
const vnParts = (ms: number) => {
  const d = new Date(ms + VN);
  return {
    hm: `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`,
    dm: `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}`,
  };
};

/** Hạn của việc: "Quá hạn 2 ngày", "Quá hạn 40 phút", "Hôm nay", "15:30 hôm nay", "31/12". */
export function dueText(t: Pick<CareTask, "dueAt" | "allDay">, now: number): string {
  const due = Date.parse(t.dueAt);
  const at = vnParts(due);
  if (due < now) {
    const days = Math.round((vnDay(now) - vnDay(due)) / DAY);
    if (days > 0) return `Quá hạn ${String(days)} ngày`;
    const mins = Math.max(1, Math.floor((now - due) / 60_000));
    return mins < 60 ? `Quá hạn ${String(mins)} phút` : `Quá hạn ${String(Math.floor(mins / 60))} giờ`;
  }
  if (due < vnDay(now, 1)) return t.allDay ? "Hôm nay" : `${at.hm} hôm nay`;
  if (due < vnDay(now, 2)) return t.allDay ? "Ngày mai" : `${at.hm} ngày mai`;
  return t.allDay ? at.dm : `${at.hm} ${at.dm}`;
}

/** Liên hệ bằng gì, tính từ hội thoại thật: khung chat còn mở thì nhắn, hết thì gọi. */
export function reachOf(
  t: Pick<CareTask, "chat" | "customer">,
  now: number,
): { by: CareMethod | "none"; text: string } {
  const until = t.chat?.openUntil === undefined ? 0 : Date.parse(t.chat.openUntil);
  if (until > now) {
    const at = vnParts(until);
    return { by: "message", text: `Nhắn được tới ${at.hm}${until < vnDay(now, 1) ? "" : ` ${at.dm}`}` };
  }
  if (t.customer.phone === undefined) return { by: "none", text: "Chưa có SĐT" };
  return t.customer.wrongPhone === true ? { by: "none", text: "SĐT sai" } : { by: "call", text: "Gọi điện" };
}

/** Kết quả đang chọn trong popup. */
export interface Draft {
  contact: CareContact | undefined;
  method: CareMethod;
  reasonId: string;
  /** Giờ máy, "2026-12-29T09:30"; "": chưa chọn. */
  at: string;
  note: string;
}

export interface DraftErrors {
  contact?: string;
  reason?: string;
  at?: string;
}
export function draftErrors(d: Draft, now: number): DraftErrors {
  if (d.contact === undefined) return { contact: "Chọn một kết quả" };
  if (d.contact === "reached" && d.reasonId === "") return { reason: "Chọn phản hồi của khách" };
  if (d.contact === "callback") {
    if (d.at === "") return { at: "Chọn ngày giờ hẹn lại" };
    if (new Date(d.at).getTime() <= now) return { at: "Giờ hẹn phải sau bây giờ" };
  }
  return {};
}

export function resultInput(
  d: Draft & { contact: CareContact },
  who: { taskId?: string | undefined; customerId: string },
): CareResultRequest {
  const note = d.note.trim();
  return {
    ...(who.taskId === undefined ? {} : { taskId: who.taskId }),
    customerId: who.customerId,
    contact: d.contact,
    method: d.method,
    ...(d.contact === "reached" ? { reasonId: d.reasonId } : {}),
    ...(d.contact === "callback" ? { callbackAt: new Date(d.at).toISOString() } : {}),
    ...(note === "" ? {} : { note }),
  };
}

/**
 * Lưu xong thì việc này ra sao, viết trước khi bấm Lưu. `task` undefined: ghi từ hồ sơ khách. `quiet`: khách đang bật
 * Không liên hệ, máy không thêm việc nào.
 */
export function afterSave(
  contact: CareContact | undefined,
  reason: Pick<CareReason, "happy"> | undefined,
  task: Pick<CareTask, "kind" | "missed"> | undefined,
  quiet = false,
): string {
  if (quiet && ((contact === "reached" && reason?.happy === false) || contact === "callback"))
    return "Khách đang bật Không liên hệ: chỉ ghi lịch sử, không thêm việc.";
  switch (contact) {
    case undefined:
      return "";
    case "reached":
      if (reason === undefined) return "";
      if (reason.happy) return task === undefined ? "Ghi vào lịch sử chăm sóc." : "Việc này xong.";
      return task?.kind === "unhappy"
        ? "Khách chưa hài lòng: việc còn mở, hạn ngày mai."
        : "Thêm việc Xử lý không hài lòng, hạn hôm nay.";
    case "no_answer":
      if (task === undefined) return "Ghi vào lịch sử chăm sóc.";
      return task.missed < MAX_RETRY
        ? `Tự hẹn lại ngày mai (lần ${String(task.missed + 1)}/${String(MAX_RETRY)}).`
        : `Đã hẹn lại ${String(MAX_RETRY)} lần: việc này đóng.`;
    case "callback":
      return "Tới giờ hẹn, việc nổi lên lại.";
    case "wrong_number":
      return "Hồ sơ khách ghi SĐT sai.";
    case "declined":
      return "Bật Không liên hệ, Không nhận quảng cáo và đóng mọi việc của khách.";
  }
}

export interface RuleText {
  name: string;
  when: string;
  /** Số ngày cài được; không có: chạy ngay. */
  days?: { label: string; say: (n: string) => string };
  closes: string;
  always?: boolean;
}
export const RULE_TEXT: Readonly<Record<CareRuleKey, RuleText>> = {
  ask: {
    name: KIND_TEXT.ask,
    when: "Sau khi đơn giao xong",
    days: { label: "Số ngày sau khi giao", say: (n) => `${n} ngày sau khi đơn giao xong` },
    closes: "Khách đã gửi yêu cầu đổi trả",
  },
  returned: { name: "Sau đơn hoàn, từ chối nhận", when: "Ngay khi đơn hoàn, hạn 24 giờ", closes: "" },
  unhappy: {
    name: KIND_TEXT.unhappy,
    when: "Khi khách nói không hài lòng, hạn trong ngày",
    closes: "",
    always: true,
  },
  second: {
    name: KIND_TEXT.second,
    when: "Khách có 1 đơn, chưa mua lại",
    days: { label: "Số ngày chưa mua lại", say: (n) => `Khách có 1 đơn, ${n} ngày chưa mua lại` },
    closes: "Khách mua",
  },
  winback: {
    name: KIND_TEXT.winback,
    when: "Quá 2 lần nhịp mua của chính khách",
    days: {
      label: "Ít nhất số ngày chưa mua",
      say: (n) => `Quá 2 lần nhịp mua của chính khách, ít nhất ${n} ngày`,
    },
    closes: "Khách mua hoặc nhắn",
  },
  vip: {
    name: KIND_TEXT.vip,
    when: "Khách trong nhóm VIP lâu chưa mua",
    days: { label: "Số ngày chưa mua", say: (n) => `Khách trong nhóm VIP, ${n} ngày chưa mua` },
    closes: "Khách mua",
  },
};

export const MAX_DAYS = 365;
/** Lỗi của ô số ngày; undefined: đúng. */
export function daysError(text: string): string | undefined {
  const n = /^\d+$/u.test(text.trim()) ? Number(text) : Number.NaN;
  return n >= 1 && n <= MAX_DAYS ? undefined : `Nhập từ 1 đến ${String(MAX_DAYS)} ngày`;
}

const plain = (s: string) => s.trim().replace(/\s+/gu, " ").toLocaleLowerCase("vi");
/** Lỗi của tên phản hồi; `id`: mục đang sửa. */
export function reasonError(name: string, all: readonly CareReason[], id: string): string | undefined {
  if (name.trim() === "") return "Nhập tên phản hồi";
  return all.some((r) => r.id !== id && plain(r.name) === plain(name)) ? "Đã có phản hồi này" : undefined;
}

/** Đổi chỗ mục thứ i với mục kề (step -1 lên, 1 xuống). */
export function moved<T>(list: readonly T[], i: number, step: -1 | 1): T[] {
  const next = [...list];
  const a = next[i];
  const b = next[i + step];
  if (a === undefined || b === undefined) return next;
  next[i] = b;
  next[i + step] = a;
  return next;
}

/** Tham số trên đường link mở một việc, một đơn. */
export const TASK_OPENERS = ["viec", "don"];
