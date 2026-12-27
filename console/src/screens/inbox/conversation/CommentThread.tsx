// Hội thoại bình luận: mỗi bình luận của khách, việc làm được ngay dưới nó, rồi trả lời công khai của shop thụt vào.
// Bấm "Trả lời công khai" hay "Nhắn riêng" chỉ chọn đích; chữ gõ ở ô soạn (Composer.tsx).
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { History, Lock } from "lucide-react";
import { listMessageRevisions, type ChannelSendMode, type ChatMessage } from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { fullTime } from "../../../app/time";
import { useNow } from "../../../app/useNow";
import { Button } from "@/components/ui/button";
import { MessageScrollerItem } from "@/components/ui/message-scroller";
import { cn } from "cn";
import { ErrorBlock, LoadingLines, Popup, PopupBody } from "../../../shared/khung";
import { PRIVATE_REPLY_READY } from "../pendingApi";
import type { Platform } from "../platform";
import { privateStatus, threadComments, type CommentNode, type PrivateStatus } from "./commentRules";
import { dayLabel, hiddenNote } from "./conversationRules";
import { drafts, type Outgoing, type ReplyMode, type ReplyTarget } from "./drafts";
import { MessageBubble, OutgoingBubble } from "./MessageBubble";

interface Shared {
  platform: Platform;
  sendMode: ChannelSendMode;
  channel: string;
  pancake: string;
  canReply: boolean;
}

export function CommentThread({
  conversationId,
  items,
  outgoing,
  ...shared
}: Shared & { conversationId: string; items: readonly ChatMessage[]; outgoing: readonly Outgoing[] }) {
  const now = useNow();
  const nodes = useMemo(() => threadComments(items), [items]);
  const target = useSyncExternalStore(drafts.subscribe, () => drafts.target(conversationId));
  const shown = new Set(nodes.map((n) => n.m.id));
  const under = (id: string) => outgoing.filter((o) => o.commentId === id);
  // Đang gửi mà không có bình luận để đứng dưới (ghi chú, bình luận cũ chưa tải): xếp cuối.
  const loose = outgoing.filter((o) => o.commentId === undefined || !shown.has(o.commentId));
  const days = nodes.map((n) => dayLabel(n.m.sentAt, now));
  return (
    <>
      {nodes.map((node, i) => (
        <MessageScrollerItem key={node.m.id} messageId={node.m.id} className="[contain-intrinsic-size:auto_8rem]">
          <Comment
            {...shared}
            node={node}
            day={days[i] === days[i - 1] ? null : (days[i] ?? null)}
            now={now}
            target={target?.commentId === node.m.id ? target : undefined}
            pending={under(node.m.id)}
          />
        </MessageScrollerItem>
      ))}
      {loose.map((o) => (
        <MessageScrollerItem key={o.key} messageId={o.key}>
          <OutgoingBubble o={o} />
        </MessageScrollerItem>
      ))}
    </>
  );
}

/** Tin vừa bấm Gửi có thể nằm giữa danh sách: cuộn cho thấy, một lần lúc hiện ra. */
const reveal = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: "nearest" });
};

function Comment({
  node: { m, replies },
  day,
  now,
  target,
  pending,
  platform,
  sendMode,
  channel,
  pancake,
  canReply,
}: Shared & {
  node: CommentNode;
  day: string | null;
  now: number;
  target: ReplyTarget | undefined;
  pending: readonly Outgoing[];
}) {
  const bubble = (x: ChatMessage, dayLine: string | null) => (
    <MessageBubble
      placed={{ m: x, day: dayLine, cont: false, last: true }}
      channel={channel}
      pancake={pancake}
      canReply={canReply}
      start={x !== m}
    />
  );
  const customer = m.direction === "in" && m.kind === "comment";
  const parentDay = dayLabel(m.sentAt, now);
  return (
    <>
      <div
        className={cn(
          "mt-1 rounded-xl px-2 pb-1",
          target !== undefined && "bg-primary-soft ring-1 ring-primary/40 ring-inset",
        )}
      >
        {bubble(m, day)}
        {customer && (
          <CommentActions
            m={m}
            now={now}
            platform={platform}
            sendMode={sendMode}
            canReply={canReply}
            target={target}
            pendingPrivate={pending.some((o) => o.box === "private")}
          />
        )}
      </div>
      {(replies.length > 0 || pending.length > 0) && (
        <div role="group" aria-label="Trả lời của shop" className="mt-1 ml-3 border-l-2 border-input pl-3">
          {replies.map((r, i) => {
            const d = dayLabel(r.sentAt, now);
            const before = replies[i - 1];
            return (
              <div key={r.id}>
                {bubble(r, d === (before === undefined ? parentDay : dayLabel(before.sentAt, now)) ? null : d)}
              </div>
            );
          })}
          {pending.map((o) => (
            <div key={o.key} ref={reveal}>
              <OutgoingBubble o={o} start />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const USED_TEXT: Readonly<Record<string, string>> = {
  queued: "Đang nhắn riêng…",
  checking: "Đang nhắn riêng…",
  in_doubt: "Đã nhắn riêng, chưa rõ khách nhận chưa",
};
const BROKEN_PRIVATE = new Set(["failed", "expired", "discarded"]);

const note = (text: ReactNode) => <span className="text-xs text-foreground-mid">{text}</span>;

function CommentActions({
  m,
  now,
  platform,
  sendMode,
  canReply,
  target,
  pendingPrivate,
}: {
  m: ChatMessage;
  now: number;
  platform: Platform;
  sendMode: ChannelSendMode;
  canReply: boolean;
  target: ReplyTarget | undefined;
  pendingPrivate: boolean;
}) {
  const conversationId = m.conversationId;
  const status = privateStatus(m, now, platform, pendingPrivate);
  const readOnly = sendMode === "read_only";
  const pick = (mode: ReplyMode) => {
    drafts.setTarget(conversationId, { commentId: m.id, mode });
  };
  const act = (mode: ReplyMode, text: string) => (
    <Button
      variant="ghost"
      size="xs"
      aria-pressed={target?.mode === mode}
      disabled={readOnly}
      className={cn(
        "px-1.5 font-semibold text-primary-strong hover:text-primary-strong max-md:h-11",
        target?.mode === mode && "bg-background",
      )}
      onClick={() => {
        pick(mode);
      }}
    >
      {text}
    </Button>
  );
  return (
    <div role="group" aria-label="Việc với bình luận" className="flex flex-wrap items-center gap-x-1.5 pt-0.5">
      {canReply && !m.removed && act("public", "Trả lời công khai")}
      <PrivatePart m={m} status={status} can={canReply && !m.removed} button={act("private", "Nhắn riêng")} />
      {canReply && !m.removed && <Locked text={m.isHidden ? "Hiện lại" : "Ẩn"} />}
      {m.isHidden &&
        note(
          m.hiddenReason === undefined
            ? "Đã ẩn trên Page"
            : `Đã ẩn trên Page · ${hiddenNote(m.hiddenReason).replace("; ", "")}`,
        )}
      {m.editedCount > 0 && <Revisions m={m} />}
    </div>
  );
}

/** Ba trạng thái nhắn riêng: còn hạn (nút, khóa tới khi HC-3 gộp), đã nhắn, quá 7 ngày. */
function PrivatePart({
  m,
  status,
  can,
  button,
}: {
  m: ChatMessage;
  status: PrivateStatus;
  can: boolean;
  button: ReactNode;
}) {
  if (status === "used") return note(USED_TEXT[m.privateReply?.state ?? ""] ?? "Đã nhắn riêng");
  if (status === "sending") return note("Đang nhắn riêng…");
  if (!can) return null;
  if (status === "expired") return note("Quá 7 ngày, không nhắn riêng được");
  if (status === "unsupported") return note("Kênh này không nhắn riêng được");
  return (
    <>
      {PRIVATE_REPLY_READY ? button : <Locked text="Nhắn riêng" />}
      {BROKEN_PRIVATE.has(m.privateReply?.state ?? "") && note("Tin riêng trước chưa gửi được")}
    </>
  );
}

function Locked({ text }: { text: string }) {
  return (
    <Button variant="ghost" size="xs" disabled className="px-1.5 max-md:h-11">
      <Lock aria-label="Đang khóa" /> {text}
    </Button>
  );
}

/** Khách đã sửa: xem các bản CRM từng thấy. */
function Revisions({ m }: { m: ChatMessage }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="link"
        size="xs"
        className="px-1.5 text-primary-strong max-md:h-11"
        onClick={() => {
          setOpen(true);
        }}
      >
        Khách đã sửa · Xem bản cũ
      </Button>
      {open && (
        <RevisionPopup
          id={m.id}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function RevisionPopup({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: queryKey("conversation.revisions", id),
    queryFn: () => unwrap(listMessageRevisions({ path: { id } })),
  });
  const old = (q.data?.items ?? []).filter((r) => r.body !== undefined);
  return (
    <Popup icon={History} title="Các bản của bình luận" text="Bản CRM đọc được, kèm giờ ghi lại." onClose={onClose}>
      <PopupBody className="gap-3">
        {q.isPending ? (
          <LoadingLines />
        ) : q.isError ? (
          <ErrorBlock error={q.error} what="các bản cũ" onRetry={() => void q.refetch()} />
        ) : old.length === 0 ? (
          <p className="text-foreground-mid">CRM không giữ được bản nào cũ hơn.</p>
        ) : (
          old.map((r) => (
            <div key={r.recordedAt}>
              <p className="pb-1 text-xs text-muted-foreground tabular-nums">{fullTime(r.recordedAt)}</p>
              <p className="rounded-lg bg-muted px-3 py-2 wrap-break-word whitespace-pre-wrap">{r.body}</p>
            </div>
          ))
        )}
      </PopupBody>
    </Popup>
  );
}
