// Quy luật thuần của hội thoại bình luận: gom trả lời dưới bình luận, trạng thái nhắn riêng, khi nào không gửi được.
// Hạn 24 giờ của hộp thư không áp cho bình luận: máy chủ chỉ chặn chỉ xem, thiếu quyền, bình luận đã xóa (công khai)
// và đã nhắn, quá 7 ngày, kênh không cho (nhắn riêng).
import type { ChannelSendMode, ChatMessage } from "../../../api";
import type { Platform } from "../pendingApi";
import { lockText } from "./composerRules";
import { privateReplyLock } from "./conversationRules";
import type { ReplyMode } from "./drafts";

export interface CommentNode {
  m: ChatMessage;
  replies: ChatMessage[];
}

/** Trả lời của shop nằm dưới bình luận cha đã tải; mọi tin khác giữ thứ tự thời gian. */
export function threadComments(items: readonly ChatMessage[]): CommentNode[] {
  const nodes = new Map<string, CommentNode>();
  const out: CommentNode[] = [];
  for (const m of items) {
    const parent = m.direction === "out" && m.kind === "comment" ? nodes.get(m.parentMessageId ?? "") : undefined;
    if (parent !== undefined) {
      parent.replies.push(m);
      continue;
    }
    const node: CommentNode = { m, replies: [] };
    nodes.set(m.id, node);
    out.push(node);
  }
  return out;
}

export type PrivateStatus = "open" | "sending" | "used" | "expired" | "unsupported";

/** `pending`: màn đang gửi tin riêng cho bình luận này (máy chủ chưa trả lời). */
export function privateStatus(m: ChatMessage, now: number, platform: Platform, pending: boolean): PrivateStatus {
  const lock = privateReplyLock(m, now);
  if (lock === "used") return "used";
  if (pending) return "sending";
  if (platform !== "facebook" && platform !== "instagram") return "unsupported";
  return lock ?? "open";
}

/** Vì sao không gửi được bình luận hay tin riêng nào từ hội thoại này; null là gửi được. */
export function commentSendLock(canReply: boolean, sendMode: ChannelSendMode): string | null {
  if (!canReply) return lockText("forbidden", "");
  return sendMode === "read_only" ? lockText("read_only", "") : null;
}

/** Vì sao không gửi được tới bình luận đang chọn. */
export function targetProblem(m: ChatMessage | undefined, mode: ReplyMode, now: number): string | null {
  if (m === undefined) return "Không còn thấy bình luận đã chọn, bấm chọn lại";
  if (m.removed) return lockText("comment_removed", "");
  if (mode === "public") return null;
  const lock = privateReplyLock(m, now);
  if (lock === null) return null;
  return lockText(lock === "used" ? "private_reply_used" : "private_reply_expired", "");
}
