// Quy luật thuần của màn Hộp chat: bộ lọc trên URL, gộp
// các lần tải theo id, giữ thứ tự khi đang cuộn, chữ số chưa đọc, giờ, nhãn, tên kênh. Không gọi API, không đụng DOM.
import type {
  ChannelAccount,
  ConversationKind,
  ConversationStatus,
  ConversationSummary,
  ListConversationsData,
} from "../../api";
import { VN_TIME_ZONE } from "../../app/time";
import type { ListQueryExtra } from "./pendingApi";
import { PLATFORM_LABEL, platformChoice, platformOf, type Platform, type PlatformChoice } from "./platform";

export const PAGE_SIZE = 50;
/** Khóa localStorage: bộ lọc lần trước trên máy này. */
export const FILTERS_STORAGE_KEY = "crm.inbox.filters";
/** Khóa localStorage: âm báo tin mới bật ("1") hay tắt. */
export const SOUND_STORAGE_KEY = "crm.inbox.sound";

export type StatusFilter = ConversationStatus | "all";
export type KindFilter = ConversationKind | "all";

export interface InboxFilters {
  /** "" là nền tảng mặc định của máy. */
  platform: PlatformChoice | "";
  /** Mã tài khoản kênh (Page); "" là mọi tài khoản. */
  page: string;
  status: StatusFilter;
  /** "" mọi người, "me", "none" (chưa ai nhận) hay mã nhân viên. */
  assignee: string;
  /** Mã nhãn; "" mọi nhãn. */
  tag: string;
  kind: KindFilter;
  unread: boolean;
  /** Chữ tìm: chỉ giữ trong màn, không lên URL hay máy (có thể là SĐT). */
  q: string;
  /** "Khách chưa trả lời" (CH16, trạng thái D): hiện danh sách nhắn lại thay danh sách hội thoại. */
  followUp: boolean;
}

/** Bộ lọc mặc định lần đầu: Đang mở, Mọi người, Mọi nhãn, Tin và comment. */
export const DEFAULT_FILTERS: InboxFilters = {
  platform: "",
  page: "",
  status: "open",
  assignee: "",
  tag: "",
  kind: "all",
  unread: false,
  q: "",
  followUp: false,
};

export const STATUS_OPTIONS: readonly [StatusFilter, string][] = [
  ["open", "Đang mở"],
  ["pending", "Chờ khách"],
  ["done", "Xong"],
  ["spam", "Spam"],
  ["all", "Mọi trạng thái"],
];

export const KIND_OPTIONS: readonly [KindFilter, string][] = [
  ["all", "Tin và bình luận"],
  ["inbox", "Chỉ tin nhắn"],
  ["comment", "Chỉ bình luận"],
];

export const STATUS_TEXT: Readonly<Record<ConversationStatus, string>> = {
  open: "Đang mở",
  pending: "Chờ khách",
  done: "Xong",
  spam: "Spam",
};

/** Tham số URL của bộ lọc; có ít nhất một thì URL là nguồn bộ lọc (không lấy bộ lọc đã lưu). */
export const FILTER_PARAMS = ["platform", "page", "status", "assignee", "tag", "kind", "unread", "followup"] as const;

const pick = <T extends string>(opts: readonly [T, string][], v: string | null, dflt: T): T =>
  opts.find(([k]) => k === v)?.[0] ?? dflt;

export function readFilters(sp: URLSearchParams): InboxFilters {
  return {
    platform: platformChoice(sp.get("platform")) ?? "",
    page: sp.get("page") ?? "",
    status: pick(STATUS_OPTIONS, sp.get("status"), DEFAULT_FILTERS.status),
    assignee: sp.get("assignee") ?? "",
    tag: sp.get("tag") ?? "",
    kind: pick(KIND_OPTIONS, sp.get("kind"), DEFAULT_FILTERS.kind),
    unread: sp.get("unread") === "1",
    q: "",
    followUp: sp.get("followup") === "1",
  };
}

/** Chỉ ghi trường khác mặc định (URL gọn; bộ lọc mặc định là URL rỗng). */
export function writeFilters(f: InboxFilters): URLSearchParams {
  const d = DEFAULT_FILTERS;
  const fields: [string, string, string][] = [
    ["platform", f.platform, d.platform],
    ["page", f.page, d.page],
    ["status", f.status, d.status],
    ["assignee", f.assignee, d.assignee],
    ["tag", f.tag, d.tag],
    ["kind", f.kind, d.kind],
    ["unread", f.unread ? "1" : "", ""],
    ["followup", f.followUp ? "1" : "", ""],
  ];
  return new URLSearchParams(fields.filter(([, v, dv]) => v !== dv).map(([k, v]) => [k, v]));
}

export function hasFilterParams(sp: URLSearchParams): boolean {
  return FILTER_PARAMS.some((k) => sp.has(k));
}

export function isDefault(f: InboxFilters): boolean {
  return writeFilters(f).toString() === "";
}

/** Chữ tìm ngắn hơn mức này không gửi (máy chủ trả 422 query_too_short). */
export const MIN_Q = 2;
/** Tìm theo số: từ 4 số cuối SĐT (customer.Search của M2). */
export const MIN_DIGITS = 4;

/** Chữ tìm đủ dài để gửi: tên từ 2 ký tự, chỉ chữ số thì từ 4 số. */
export function searchable(q: string): boolean {
  const t = q.trim();
  return /^\d+$/.test(t) ? t.length >= MIN_DIGITS : t.length >= MIN_Q;
}

export type ListQuery = NonNullable<ListConversationsData["query"]> & ListQueryExtra;

/** Tham số listConversations của bộ lọc (trang đầu, không con trỏ). */
export function listQuery(f: InboxFilters): ListQuery {
  const q: ListQuery = {};
  if (f.platform !== "" && f.platform !== "all") q.platform = f.platform;
  if (f.status !== "all") q.status = f.status;
  if (f.kind !== "all") q.kind = f.kind;
  if (f.assignee !== "") q.assignee = f.assignee;
  if (f.tag !== "") q.tagId = f.tag;
  if (f.page !== "") q.pageId = f.page;
  if (f.unread) q.unread = true;
  if (searchable(f.q)) q.q = f.q.trim();
  q.limit = PAGE_SIZE;
  return q;
}

/** Một lần tải: các dòng và lúc gửi yêu cầu (ms của máy). Lần tải gửi sau là bản mới hơn. */
export interface Stamped {
  at: number;
  rows: readonly ConversationSummary[];
}

/** Thứ tự của máy chủ: lastMessageAt giảm dần, rồi id giảm dần. */
export function compareRows(a: ConversationSummary, b: ConversationSummary): number {
  const t = Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt);
  if (t !== 0) return t;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

/** Gộp các lần tải theo id (mỗi id lấy bản của lần tải gửi sau cùng) rồi sắp lại theo (lastMessageAt, id). */
export function mergeRows(loads: readonly Stamped[]): ConversationSummary[] {
  const best = new Map<string, { at: number; row: ConversationSummary }>();
  for (const l of loads) {
    for (const row of l.rows) {
      const cur = best.get(row.id);
      if (cur === undefined || l.at >= cur.at) best.set(row.id, { at: l.at, row });
    }
  }
  return [...best.values()].map((v) => v.row).sort(compareRows);
}

/** Danh sách đang đứng yên (người xem cuộn xuống): thứ tự và giờ tin cuối lúc rời đầu danh sách. */
export interface Held {
  order: readonly string[];
  at: ReadonlyMap<string, number>;
  newest: number;
}

export function holdOrder(rows: readonly ConversationSummary[]): Held {
  const at = new Map(rows.map((r) => [r.id, Date.parse(r.lastMessageAt)]));
  return { order: rows.map((r) => r.id), at, newest: Math.max(0, ...at.values()) };
}

/**
 * Dòng vẽ khi đang đứng yên: giữ thứ tự cũ (nội dung dòng vẫn mới), hội thoại mới tới chưa chen vào, dòng cũ tải thêm
 * nối ở cuối. `fresh`: số hội thoại có tin mới từ lúc đứng yên.
 */
export function heldRows(held: Held, rows: readonly ConversationSummary[]) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const kept = held.order.flatMap((id) => byId.get(id) ?? []);
  let fresh = 0;
  const older: ConversationSummary[] = [];
  for (const r of rows) {
    const t = Date.parse(r.lastMessageAt);
    const before = held.at.get(r.id);
    if (t > (before ?? held.newest)) fresh++;
    else if (before === undefined) older.push(r);
  }
  return { rows: [...kept, ...older], fresh };
}

/** Số chưa đọc trên huy hiệu: trên 99 → "99+" (số thật đặt trong aria-label). */
export function unreadText(n: number): string {
  return n > 99 ? "99+" : String(n);
}

const VN_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: VN_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const VN_HM = new Intl.DateTimeFormat("en-GB", {
  timeZone: VN_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const VN_DM = new Intl.DateTimeFormat("en-GB", { timeZone: VN_TIME_ZONE, day: "2-digit", month: "2-digit" });

/** Giờ tin cuối ở dòng hội thoại: "vừa xong", "n phút", "09:14" (cùng ngày), "Hôm qua", "20/11" (giờ Việt Nam). */
export function timeText(iso: string, now: number): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const diff = now - ms;
  if (diff < 60_000) return "vừa xong";
  if (diff < 3_600_000) return `${String(Math.floor(diff / 60_000))} phút`;
  const day = VN_DAY.format(ms);
  if (day === VN_DAY.format(now)) return VN_HM.format(ms);
  if (day === VN_DAY.format(now - 86_400_000)) return "Hôm qua";
  return VN_DM.format(ms);
}

// Màu nhãn là tên token của hệ thiết kế. Tên lạ → sắc trung tính.
const TAG_CLASS: Readonly<Record<string, string>> = { soft: "lb-1", surface: "lb-2", success: "lb-3", edge: "lb-4" };

export function tagClass(color: string): string {
  return `lb ${TAG_CLASS[color] ?? "lb-2"}`;
}

/** Chữ cái đầu của tên (ảnh đại diện chữ); tên rỗng → "?". */
/** Chữ trên ảnh đại diện: chữ đầu của từ đầu và từ cuối ("Lan Phương" → "LP"); một từ thì một chữ. */
export function initial(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w !== "");
  const first = words.at(0)?.at(0);
  if (first === undefined) return "?";
  const last = words.length > 1 ? (words.at(-1)?.at(0) ?? "") : "";
  return (first + last).toLocaleUpperCase("vi-VN");
}

const BADGE: Readonly<Record<Platform, string>> = {
  facebook: "FB",
  tiktok: "TT",
  zalo: "Z",
  zalo_personal: "Z",
  instagram: "IG",
  shopee: "SP",
  other: "?",
};

/**
 * Biểu tượng chữ của kênh; page Pancake theo
 * nền tảng gốc của page (ux-1612).
 */
export function channelBadge(a: Pick<ChannelAccount, "channel" | "externalId">): string {
  return BADGE[platformOf(a)];
}

/** Tên loại tài khoản trong câu chữ: Page cho Facebook và page Pancake. */
export function accountNoun(a: Pick<ChannelAccount, "channel">): string {
  if (a.channel === "zalo") return "Zalo OA";
  return a.channel === "facebook" || a.channel === "pancake" ? "Page" : "Tài khoản";
}

/** Tên nền tảng của kênh trong câu chữ (page Pancake: nền tảng gốc của page). */
export function channelName(a: Pick<ChannelAccount, "channel" | "externalId">): string {
  if (a.channel === "zalo") return "Zalo";
  if (a.channel === "facebook") return "Facebook";
  return a.channel === "pancake" ? PLATFORM_LABEL[platformOf(a)] : a.channel;
}

/** Chip trạng thái cạnh tên tài khoản; null khi bình thường. */
export function accountChip(a: ChannelAccount): { text: string; cls: string } | null {
  if (a.status === "degraded") return { text: "Mất kết nối", cls: "chip chip-err" };
  if (a.status === "disconnected") return { text: "Đã ngắt", cls: "chip" };
  if (a.sendMode === "read_only") return { text: "Chỉ xem", cls: "chip" };
  return null;
}

/** Lý do mất kết nối theo statusReason của máy chủ. */
export function degradedReason(a: ChannelAccount): string {
  const r = a.statusReason ?? "";
  if (r.startsWith("meta_policy")) return "Meta đang hạn chế Page này.";
  if (r === "missing_permissions") return "Page thiếu quyền mà CRM cần (có người đã gỡ bớt quyền).";
  if (r === "token_invalid" || r === "auth_failed") {
    return "Facebook không còn nhận mã truy cập của Page (đổi mật khẩu hoặc gỡ quyền).";
  }
  return `${channelName(a)} báo lỗi kết nối.`;
}
