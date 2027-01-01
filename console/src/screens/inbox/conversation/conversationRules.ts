// Quy luật thuần của màn hội thoại: trạng thái gửi → chữ và nút, khóa nhắn riêng (CH05), câu lý do lỗi gửi, gộp trang
// tin, dải ngày và nhóm tin. Ô soạn khóa hay mở: composerRules.ts. Không gọi API, không đụng DOM.
import type { ChatMessage, Grant, MessagePage, SendDenyReason } from "../../../api";
import { VN_TIME_ZONE } from "../../../app/time";
import type { Outgoing } from "./drafts";

/** Có quyền perm ở phạm vi cả shop hoặc đúng Page pageId (máy chủ vẫn kiểm; thiếu → 404/403). */
export function canOnPage(grants: readonly Grant[], perm: string, pageId: string): boolean {
  return grants.some(
    (g) => g.permission === perm && (g.scope.type === "all" || (g.scope.type === "page" && g.scope.id === pageId)),
  );
}

/** "1.234". */
export const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Câu (đậm) khi chính sách gửi của kênh không cho gửi, theo lý do (SendDenyReason). */
export const DENY_TEXT: Readonly<Record<SendDenyReason, string>> = {
  window_closed: "Đã quá hạn trả lời kể từ tin cuối của khách, chờ khách nhắn lại",
  blocked_by_user: "Khách đã chặn tin nhắn từ Page",
  no_permission: "Page chưa có quyền gửi tin, quản trị cần kết nối lại Page",
  read_only: "Page đang ở chế độ chỉ xem",
  private_reply_used: "Comment này đã được nhắn riêng: Facebook chỉ cho một tin riêng mỗi comment",
  private_reply_expired: "Đã quá 7 ngày kể từ lúc comment: Facebook không cho nhắn riêng",
  comment_removed: "Khách đã xóa comment này",
};

export const isDenyReason = (v: unknown): v is SendDenyReason => typeof v === "string" && Object.hasOwn(DENY_TEXT, v);

/** Mã lý do lỗi gửi (fail_reason) → câu tiếng Việt; chép từ internal/modules/conversation/internal/send/state.go. */
const FAIL_TEXT: Readonly<Record<string, string>> = {
  window_closed: "Đã quá hạn trả lời kể từ tin cuối của khách, chờ khách nhắn lại",
  blocked_by_user: "Khách đã chặn tin nhắn từ Page",
  read_only: "Page đang ở chế độ chỉ xem, tin chưa được gửi",
  no_permission: "Page chưa có quyền gửi tin (cần kết nối lại Page)",
  comment_removed: "Comment đã bị xóa",
  private_reply_used: "Comment này đã được nhắn riêng: Facebook chỉ cho một tin riêng mỗi comment",
  private_reply_expired: "Đã quá 7 ngày kể từ lúc comment: Facebook không cho nhắn riêng",
  auth: "Token của Page hết hiệu lực: quản trị cần kết nối lại Page",
  rate_limited: "Facebook đang giới hạn số tin gửi, thử lại sau ít phút",
  not_sent: "Chưa gửi được tới Facebook",
  rejected: "Facebook từ chối tin này",
  no_adapter: "Kênh của Page chưa được bật trên máy chủ",
  attachment_gone: "Ảnh không còn trên kho tệp",
  media_expired: "Tệp đã hết hạn, chọn lại tệp",
  media_rejected: "Facebook không nhận tệp này",
  in_doubt: "Không rõ tin đã tới khách chưa",
  expired: "Quá hạn chờ (tin 3 phút, trả lời comment và nhắn riêng 5 phút) mà chưa gửi được",
  auto_dropped: "Tin tự động không gửi kịp hoặc không rõ đã tới khách, đã bỏ (không gửi lại)",
  auto_skipped: "Tin trước trong cùng lần nhắn không gửi được nên tin này cũng bỏ",
  auto_unknown: "Không rõ tin riêng tự động đã tới khách chưa, không gửi lại: xem hộp thư của khách trước khi nhắn",
};

export function failText(code: string | undefined): string {
  return (code === undefined ? undefined : FAIL_TEXT[code]) ?? "Chưa gửi được tin";
}

/** Kênh từ chối tin ảnh, video: gửi lại đúng tệp đó cũng hỏng. */
function rejectedFile(m: ChatMessage): string | null {
  const type = m.attachments[0]?.type;
  if ((m.failReason !== "rejected" && m.failReason !== "media_rejected") || (type !== "image" && type !== "video"))
    return null;
  const name = type === "image" ? "ảnh" : "video";
  return `Facebook không nhận ${name} này, thử ${name} khác`;
}

/** Lý do lỗi tạm: khách chắc chắn chưa nhận nên gửi lại an toàn. */
const TEMPORARY = new Set(["rate_limited", "not_sent"]);

/** Hiển thị trạng thái gửi của một tin ra. */
export type StatusView =
  | { kind: "line"; tone: "ok" | "wait" | "muted"; text: string; note?: string }
  | { kind: "fix"; title: string; text: string; warn?: string; resend: boolean; discard: boolean; confirm: boolean };

export function statusView(m: ChatMessage): StatusView | null {
  const wait = m.kind === "message" ? "3 phút" : "5 phút";
  // Máy chủ chờ tin có tệp lâu hơn (lateGrace): Pancake còn đang chuyển tệp sang Facebook.
  const file = m.kind === "message" && m.attachments.length > 0;
  switch (m.sendStatus) {
    case undefined:
      return null;
    case "queued":
      return { kind: "line", tone: "wait", text: "Đang gửi…" };
    case "sent":
      return { kind: "line", tone: "ok", text: "Đã gửi" };
    case "checking":
      return {
        kind: "line",
        tone: "wait",
        text: file ? "Đang gửi…" : "Đang kiểm tra",
        note: file
          ? "Facebook đang nhận tệp, có thể tới 3 phút, chưa cần gửi lại"
          : "mạng chập chờn, đang chờ Facebook xác nhận (tối đa 60 giây)",
      };
    case "in_doubt":
      return {
        kind: "fix",
        title: "Không rõ đã gửi chưa.",
        text: file
          ? "Chờ gần 3 phút vẫn chưa thấy Facebook xác nhận. CRM không tự gửi lại."
          : "Mạng rớt đúng lúc gửi; sau 60 giây vẫn chưa thấy Facebook xác nhận. CRM không tự gửi lại.",
        warn: "Gửi lại thì khách có thể nhận hai lần. Xem trên điện thoại Page trước nếu được.",
        resend: true,
        discard: true,
        confirm: true,
      };
    case "expired":
      return {
        kind: "fix",
        title: "Chưa gửi được.",
        text: `Quá ${wait} Facebook vẫn bận nên CRM dừng, khách chưa nhận tin này. Không tự gửi trễ.`,
        resend: true,
        discard: true,
        confirm: false,
      };
    case "failed": {
      const temp = m.failReason !== undefined && TEMPORARY.has(m.failReason);
      return {
        kind: "fix",
        title: "Lỗi:",
        text: rejectedFile(m) ?? failText(m.failReason),
        resend: temp,
        discard: true,
        confirm: false,
      };
    }
    case "discarded":
      return {
        kind: "line",
        tone: "muted",
        text: "Đã bỏ, không gửi",
        ...(m.failReason?.startsWith("auto_") === true ? { note: failText(m.failReason) } : {}),
      };
  }
}

/** Tin riêng đang sống của comment: queued, sent, checking, in_doubt. */
const LIVE_PRIVATE = new Set(["queued", "sent", "checking", "in_doubt"]);
const PRIVATE_REPLY_DAYS = 7;

/** Vì sao comment không nhắn riêng được nữa: "used" đã nhắn, "expired" quá 7 ngày; null còn nhắn được. */
export function privateReplyLock(m: ChatMessage, nowMs: number): "used" | "expired" | null {
  if (m.privateReply !== undefined && LIVE_PRIVATE.has(m.privateReply.state)) return "used";
  if (nowMs - Date.parse(m.sentAt) > PRIVATE_REPLY_DAYS * 86_400_000) return "expired";
  return null;
}

/** Tin dài quá 8 dòng (hoặc quá 600 ký tự) thì gọn lại kèm "Xem hết (n ký tự)". */
export function isLong(body: string): boolean {
  return body.length > 600 || body.split("\n").length > 8;
}

/** Tin cuối cùng của khách (để đánh dấu đã đọc tới đó). */
export function lastInbound(items: readonly ChatMessage[]): ChatMessage | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const m = items[i];
    if (m?.direction === "in" && m.origin === "customer") return m;
  }
  return undefined;
}

/** Gộp các trang tin theo id (bản sau thắng), giữ thứ tự thời gian gửi rồi id. */
export function mergeMessages(pages: readonly (readonly ChatMessage[])[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const p of pages) for (const m of p) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => {
    const t = Date.parse(a.sentAt) - Date.parse(b.sentAt);
    return t !== 0 ? t : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** Trang `p` với các tin `items` và con trỏ tin cũ hơn (undefined: đã hết tin cũ). */
function withOlder(p: MessagePage, olderCursor: string | undefined, items: ChatMessage[]): MessagePage {
  const next: MessagePage = { ...p, items };
  delete next.olderCursor;
  return olderCursor === undefined ? next : { ...next, olderCursor };
}

/**
 * Trang tin mới nhất vừa tải, gộp vào phần đã xem của hội thoại: giữ các tin cũ đã bấm "Xem tin cũ hơn". Hai phần không
 * chạm nhau (nhiều tin tới hơn một trang) thì bỏ phần cũ, để không thiếu tin ở giữa mà không ai biết.
 */
export function mergeLatest(seen: MessagePage | undefined, latest: MessagePage): MessagePage {
  if (seen === undefined) return latest;
  const first = latest.items[0];
  if (first === undefined || !seen.items.some((m) => m.id === first.id)) return latest;
  return withOlder(latest, seen.olderCursor, mergeMessages([seen.items, latest.items]));
}

/** Trang tin cũ hơn vừa tải, nối vào đầu phần đã xem. */
export function prependOlder(seen: MessagePage, older: MessagePage): MessagePage {
  return withOlder(seen, older.olderCursor, mergeMessages([older.items, seen.items]));
}

/** Lý do ẩn comment → đoạn đầu câu dưới chip "Đã ẩn trên Page". */
const HIDDEN_REASON_TEXT: Readonly<Record<NonNullable<ChatMessage["hiddenReason"]>, string>> = {
  auto_phone: "tự ẩn vì có SĐT",
  auto_all: "tự ẩn (ẩn mọi comment)",
  automation: "tự ẩn theo cài đặt",
  staff: "nhân viên ẩn trong CRM",
  page_external: "ẩn trên Facebook ngoài CRM",
};

/** "tự ẩn vì có SĐT; " theo lý do ẩn; không có lý do → "". */
export function hiddenNote(reason: ChatMessage["hiddenReason"]): string {
  return reason === undefined ? "" : `${HIDDEN_REASON_TEXT[reason]}; `;
}

const dayKey = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: VN_TIME_ZONE }).format(ms);

/** Nhãn dải ngày giữa dòng tin: "Hôm nay", "Hôm qua", "20/11", năm khác "20/11/2025" (giờ Việt Nam). */
export function dayLabel(iso: string, nowMs: number): string {
  const ms = Date.parse(iso);
  const key = dayKey(ms);
  if (key === dayKey(nowMs)) return "Hôm nay";
  if (key === dayKey(nowMs - 86_400_000)) return "Hôm qua";
  const [y, m, d] = key.split("-");
  const sameYear = y === dayKey(nowMs).slice(0, 4);
  return `${d ?? ""}/${m ?? ""}${sameYear ? "" : `/${y ?? ""}`}`;
}

/** Tin đã xếp chỗ: dải ngày trước nó (nếu là tin đầu của ngày), có liền với tin trước, có phải tin cuối nhóm. */
export interface PlacedMessage {
  m: ChatMessage;
  day: string | null;
  cont: boolean;
  last: boolean;
}

/** Khóa nhóm: tin liền nhau cùng khóa (cùng người, cùng ngày) gom lại; tin hệ thống, comment, ghi chú, dòng Facebook tự chèn không gom. */
function groupKey(m: ChatMessage): string | null {
  if (m.kind === "system" || m.kind === "comment" || m.kind === "note" || m.origin === "history") return null;
  if (commentNotice(m) !== null) return null;
  if (m.direction === "in") return "in";
  return m.origin === "automation" ? "out:auto" : `out:${m.senderName ?? m.sender?.name ?? ""}`;
}

const COMMENT_NOTICE =
  /^Bạn đang phản hồi bình luận của người dùng [^(]*\((https:\/\/(?:www\.)?facebook\.com\/[^\s)]+)\)$/;

/**
 * Tin riêng gửi từ bình luận thì Facebook tự chèn vào hội thoại một dòng "Bạn đang phản hồi bình luận…(link)", Pancake
 * trả về như tin của Page. Trả link bình luận của dòng đó; tin thường → null.
 */
export function commentNotice(m: ChatMessage): string | null {
  if (m.direction !== "out" || m.kind !== "message" || m.origin !== "page_external" || m.attachments.length > 0)
    return null;
  return COMMENT_NOTICE.exec((m.body ?? "").trim().normalize("NFC"))?.[1] ?? null;
}

/** Dải ngày và gom tin liền nhau: giờ và trạng thái gửi chỉ ghi dưới tin cuối của nhóm. */
export function placeMessages(items: readonly ChatMessage[], nowMs: number): PlacedMessage[] {
  const out: PlacedMessage[] = [];
  let prevDay = "";
  items.forEach((m, i) => {
    const key = dayKey(Date.parse(m.sentAt));
    const day = key === prevDay ? null : dayLabel(m.sentAt, nowMs);
    prevDay = key;
    const g = groupKey(m);
    const prev = items[i - 1];
    const next = items[i + 1];
    const same = (o: ChatMessage | undefined) =>
      o !== undefined && g !== null && groupKey(o) === g && dayKey(Date.parse(o.sentAt)) === key;
    const failed = m.sendStatus !== undefined && m.sendStatus !== "sent" && m.sendStatus !== "queued";
    out.push({ m, day, cont: day === null && same(prev), last: !same(next) || failed });
  });
  return out;
}

/** Giờ máy nhân viên và giờ máy chủ lệch nhau chừng này vẫn nhận ra cùng một tin. */
const CLOCK_SLACK_MS = 5_000;

/**
 * Tin đang chờ còn phải vẽ. Máy chủ ghi tin rồi báo realtime trước khi trả lời lệnh gửi (mạng chậm thì cách vài giây):
 * tin đó đã nằm trong danh sách, vẽ thêm bản đang chờ thì nhân viên tưởng gửi hai lần.
 */
export function unseenOutgoing(outgoing: readonly Outgoing[], items: readonly ChatMessage[]): readonly Outgoing[] {
  return outgoing.filter(
    (o) =>
      o.phase !== "sending" ||
      o.media !== undefined ||
      o.image !== undefined ||
      !items.some((m) => m.direction === "out" && m.body === o.text && Date.parse(m.sentAt) >= o.at - CLOCK_SLACK_MS),
  );
}

/**
 * Link video của Facebook để phát ngay trong CRM. Pancake trả link ở máy chủ `scontent…fbcdn.net`; trình duyệt mở link đó
 * thì Facebook chuyển hướng sang `video.xx.fbcdn.net` và thẻ video báo lỗi, gọi thẳng máy chủ sau thì phát được (thử
 * thật 29/12/2026). Link khác giữ nguyên.
 */
export const playableVideoUrl = (url: string) =>
  url.replace(/^https:\/\/scontent[a-z0-9.-]*\.fbcdn\.net\//, "https://video.xx.fbcdn.net/");
