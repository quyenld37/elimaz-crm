// Quy luật thuần của ô soạn: phím Enter, khóa hay mở, gửi lại có phải hỏi không, độ dài chữ. Không gọi API, không đụng DOM.
import type { ChannelSendMode, ChatMessage, SendDenyReason, SendPolicy } from "../../../api";
import { statusView, thousands } from "./conversationRules";
import type { Box, Outgoing } from "./drafts";

export interface EnterKey {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode: number;
}

/** Safari báo Enter chốt chữ của bộ gõ bằng keyCode 229, isComposing đã về false. */
const IME_KEY = 229;

/** Enter gửi, Shift + Enter xuống dòng; màn cảm ứng không có Shift nên Enter xuống dòng. */
export function keyAction(e: EnterKey, touch: boolean): "send" | "newline" | "none" {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === IME_KEY) return "none";
  return e.shiftKey || touch ? "newline" : "send";
}

export type LockReason = SendDenyReason | "forbidden";
export type SendState =
  { locked: true; reason: LockReason; text: string } | { locked: false; left: string | null; warn: boolean };

export function lockText(reason: LockReason, channel: string): string {
  switch (reason) {
    case "forbidden":
      return "Bạn chưa được cấp quyền trả lời ở trang này";
    case "read_only":
      return "Chỉ xem: CRM không gửi gì ra ngoài";
    case "blocked_by_user":
      return "Khách đã chặn trang, tin gửi đi không tới";
    case "no_permission":
      return "Trang chưa có quyền gửi tin, nhờ quản lý kết nối lại";
    case "window_closed":
      // Facebook 24 giờ, Zalo OA 48 giờ (máy chủ quyết): câu không ghi số giờ.
      return `Đã quá hạn trả lời trên ${channel} kể từ tin cuối của khách, chờ khách nhắn lại`;
    case "private_reply_used":
      return "Bình luận này đã được nhắn riêng một lần";
    case "private_reply_expired":
      return "Đã quá 7 ngày từ lúc bình luận, không nhắn riêng được nữa";
    case "comment_removed":
      return "Khách đã xóa bình luận này";
  }
}

const HOUR = 3_600_000;

/** Ô trả lời khóa (kèm lý do) hay mở (kèm thời gian còn lại; dưới 1 giờ thì cảnh báo). */
export function sendState(
  policy: SendPolicy,
  sendMode: ChannelSendMode,
  now: number,
  who: { canReply: boolean; channel: string },
): SendState {
  const lock = (reason: LockReason): SendState => ({ locked: true, reason, text: lockText(reason, who.channel) });
  if (!who.canReply) return lock("forbidden");
  if (sendMode === "read_only") return lock("read_only");
  if (!policy.allowed) return lock(policy.reason ?? "window_closed");
  if (policy.until === undefined) return { locked: false, left: null, warn: false };
  const left = Date.parse(policy.until) - now;
  if (left <= 0) return lock("window_closed");
  const minutes = Math.floor(left / 60_000);
  const text =
    left >= HOUR ? `${String(Math.floor(left / HOUR))} giờ` : minutes < 1 ? "dưới 1 phút" : `${String(minutes)} phút`;
  return { locked: false, left: `Còn ${text} để trả lời`, warn: left < HOUR };
}

/** ask: khách có thể nhận hai lần nên phải hỏi; no: máy chủ không cho gửi lại tin này. */
export type Resend = "now" | "ask" | "no";

export function canResend(m: ChatMessage): Resend {
  const v = statusView(m);
  if (v?.kind !== "fix" || !v.resend) return "no";
  return v.confirm ? "ask" : "now";
}

/** Máy chủ nhớ khóa chống trùng 72 giờ (ADR-41); quá mốc này gửi lại không còn chắc là không trùng. */
const KEY_SAFE_MS = 48 * HOUR;

/** Tin chưa tới máy chủ, gửi lại bằng khóa cũ. */
export function canRetry(o: Pick<Outgoing, "phase" | "at">, now: number): Resend {
  return o.phase === "unknown" && now - o.at > KEY_SAFE_MS ? "ask" : "now";
}

/** Loại chữ đang gõ: ba bản nháp của ô soạn, và trả lời công khai dưới bình luận. */
export type TextKind = Box | "comment";

/** Giới hạn của hợp đồng (SendMessage, ConversationNote, SendPrivateReply) và máy chủ (trả lời bình luận 8.000). */
const TEXT_LIMIT: Readonly<Record<TextKind, number>> = { reply: 2_000, private: 2_000, note: 4_000, comment: 8_000 };
const PIECE: Readonly<Record<TextKind, string>> = {
  reply: "tin",
  private: "tin",
  note: "ghi chú",
  comment: "bình luận",
};

export function textProblem(text: string, kind: TextKind): string | null {
  const n = Array.from(text).length;
  if (n <= TEXT_LIMIT[kind]) return null;
  return `Dài ${thousands(n)} chữ, tối đa ${thousands(TEXT_LIMIT[kind])}. Tách thành hai ${PIECE[kind]}.`;
}
