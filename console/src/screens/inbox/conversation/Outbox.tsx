// Người đưa tin: gửi lần lượt các tin đang chờ của từng hội thoại. Nằm ở InboxScreen, ngoài khung chat, nên đổi hội
// thoại lúc đang gửi không cắt ngang; tin gửi theo mã hội thoại ghi trong chính nó, không theo hội thoại đang mở.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import {
  addConversationNote,
  replyToComment,
  sendMessage,
  sendPrivateReply,
  uploadConversationMedia,
  type ChatMessage,
  type MessagePage,
} from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
import { outcomeUnknown, useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { drafts, type Outgoing } from "./drafts";
import {
  idem,
  latestMessagesQuery,
  messagesKey,
  putMessages,
  refreshConversation,
  sendErrorText,
} from "./messageWrites";

export const useOutbox = (conversationId: string) =>
  useSyncExternalStore(drafts.subscribe, () => drafts.outbox(conversationId));

/** Khóa chống trùng là khóa của chính tin (o.key), không phải khóa useWriteAction sinh: hai tin cùng chữ vẫn là hai tin. */
async function post(_key: string, o: Outgoing): Promise<ChatMessage> {
  const path = { id: o.conversationId };
  const headers = idem(o.key);
  if (o.media !== undefined) {
    const { mediaId } = await unwrap(uploadConversationMedia({ path, body: o.media.blob, headers }));
    return unwrap(sendMessage({ path, body: { mediaId }, headers: idem(o.media.sendKey) }));
  }
  if (o.image !== undefined) return unwrap(sendMessage({ path, body: { attachmentFileId: o.image.fileId }, headers }));
  if (o.box === "note") return unwrap(addConversationNote({ path, body: { text: o.text }, headers }));
  if (o.commentId === undefined) return unwrap(sendMessage({ path, body: { text: o.text }, headers }));
  const body = { commentMessageId: o.commentId, text: o.text };
  return o.box === "private"
    ? unwrap(sendPrivateReply({ path, body, headers }))
    : unwrap(replyToComment({ path, body, headers }));
}

export function Outbox() {
  const ids = useSyncExternalStore(drafts.subscribe, drafts.sending);
  return ids.map((id) => <Sender key={id} conversationId={id} />);
}

function Sender({ conversationId }: { conversationId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const items = useOutbox(conversationId);
  const { run } = useWriteAction(post);
  const waiting = items.find((o) => o.phase === "waiting");
  const busy = waiting !== undefined || items.some((o) => o.phase === "sending");
  const next = busy ? undefined : items.find((o) => o.phase === "queued");

  useEffect(() => {
    if (next === undefined) return;
    const deliver = async () => {
      const { key } = next;
      const picture = next.media !== undefined || next.image !== undefined;
      drafts.mark(key, { phase: "sending" });
      const r = await run(next);
      if (r.ok) {
        // Tin riêng nằm ở hội thoại tin nhắn của khách, không phải hội thoại bình luận đang gửi.
        putMessages(qc, r.data.conversationId, [r.data]);
        if (next.box === "private") {
          const privateReply = { state: r.data.sendStatus ?? "queued", messageId: r.data.id };
          qc.setQueryData<MessagePage>(messagesKey(conversationId), (p) =>
            p === undefined
              ? p
              : { ...p, items: p.items.map((m) => (m.id === next.commentId ? { ...m, privateReply } : m)) },
          );
          refreshConversation(qc, r.data.conversationId);
          toast.success("Đã gửi tin riêng", {
            description: "Tin nằm ở hội thoại tin nhắn của khách.",
            action: {
              label: "Mở",
              onClick: () => void navigate({ pathname: `/inbox/${r.data.conversationId}`, search: location.search }),
            },
          });
        }
        if (picture && (next.text !== "" || next.batch !== undefined))
          drafts.mark(key, { phase: "waiting", messageId: r.data.id });
        else drafts.sent(key);
      } else {
        const refused = r.error instanceof ApiError && !outcomeUnknown(r.error);
        drafts.mark(key, refused ? { phase: "failed", why: sendErrorText(r.error) } : { phase: "unknown" });
        drafts.releaseText(key);
      }
      refreshConversation(qc, conversationId);
      // Vừa nhắn thì khách này không còn là "chưa trả lời" nữa.
      if (r.ok && next.box === "reply") void qc.invalidateQueries({ queryKey: queryKey("conversation.followups") });
    };
    // Chờ một nhịp: StrictMode gắn, gỡ, gắn lại thì chỉ lần cuối gửi.
    const t = setTimeout(() => void deliver(), 0);
    return () => {
      clearTimeout(t);
    };
  }, [next, run, qc, conversationId, navigate]);

  // Còn ảnh hay chữ đi sau: chờ ảnh này tới khách rồi mới gửi tiếp (máy chủ không giữ thứ tự hai tin).
  const page = useQuery({
    ...latestMessagesQuery(conversationId),
    enabled: waiting !== undefined,
    refetchInterval: waiting === undefined ? false : 2_000,
  }).data;
  const sent = page?.items.find((m) => m.id === waiting?.messageId);
  useEffect(() => {
    if (waiting !== undefined && sent !== undefined) drafts.mediaResult(waiting.key, sent, crypto.randomUUID());
  }, [waiting, sent]);
  return null;
}
