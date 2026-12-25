// Người đưa tin: gửi lần lượt các tin đang chờ của từng hội thoại. Nằm ở InboxScreen, ngoài khung chat, nên đổi hội
// thoại lúc đang gửi không cắt ngang; tin gửi theo mã hội thoại ghi trong chính nó, không theo hội thoại đang mở.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { addConversationNote, sendMessage, type ChatMessage } from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
import { outcomeUnknown, useWriteAction } from "../../../app/idempotency";
import { sendMedia, uploadConversationMedia } from "../pendingApi";
import { drafts, type Outgoing } from "./drafts";
import { idem, latestMessagesQuery, putMessages, refreshConversation, sendErrorText } from "./messageWrites";

export const useOutbox = (conversationId: string) =>
  useSyncExternalStore(drafts.subscribe, () => drafts.outbox(conversationId));

/** Khóa chống trùng là khóa của chính tin (o.key), không phải khóa useWriteAction sinh: hai tin cùng chữ vẫn là hai tin. */
async function post(_key: string, o: Outgoing): Promise<ChatMessage> {
  const path = { id: o.conversationId };
  const headers = idem(o.key);
  if (o.media !== undefined) {
    const { mediaId } = await uploadConversationMedia(o.conversationId, o.media.blob, o.key);
    return sendMedia(o.conversationId, mediaId, o.media.sendKey);
  }
  return o.box === "note"
    ? unwrap(addConversationNote({ path, body: { text: o.text }, headers }))
    : unwrap(sendMessage({ path, body: { text: o.text }, headers }));
}

export function Outbox() {
  const ids = useSyncExternalStore(drafts.subscribe, drafts.sending);
  return ids.map((id) => <Sender key={id} conversationId={id} />);
}

function Sender({ conversationId }: { conversationId: string }) {
  const qc = useQueryClient();
  const items = useOutbox(conversationId);
  const { run } = useWriteAction(post);
  const waiting = items.find((o) => o.phase === "waiting");
  const busy = waiting !== undefined || items.some((o) => o.phase === "sending");
  const next = busy ? undefined : items.find((o) => o.phase === "queued");

  useEffect(() => {
    if (next === undefined) return;
    const deliver = async () => {
      const { key, media } = next;
      drafts.mark(key, { phase: "sending" });
      const r = await run(next);
      if (r.ok) {
        putMessages(qc, conversationId, [r.data]);
        if (media !== undefined && next.text !== "") drafts.mark(key, { phase: "waiting", messageId: r.data.id });
        else drafts.done(key);
      } else {
        const refused = r.error instanceof ApiError && !outcomeUnknown(r.error);
        drafts.mark(key, refused ? { phase: "failed", why: sendErrorText(r.error) } : { phase: "unknown" });
        drafts.releaseText(key);
      }
      refreshConversation(qc, conversationId);
    };
    // Chờ một nhịp: StrictMode gắn, gỡ, gắn lại thì chỉ lần cuối gửi.
    const t = setTimeout(() => void deliver(), 0);
    return () => {
      clearTimeout(t);
    };
  }, [next, run, qc, conversationId]);

  // Có chữ đi kèm ảnh: chờ ảnh tới khách rồi mới gửi chữ (máy chủ không giữ thứ tự hai tin).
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
