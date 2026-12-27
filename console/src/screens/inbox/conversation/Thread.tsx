// Khung chat (cột giữa): đầu khung, tin nhắn, ô soạn. Mỗi hội thoại một khung riêng (key), nên không trạng thái nào của
// hội thoại trước sót lại. Đang ở đáy thì theo tin mới; đang đọc ở trên thì đứng yên và hiện nút.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowDown, MessageSquare, MessagesSquare } from "lucide-react";
import { getMe, listMessages, markConversationRead, type ConversationDetail, type MessagePage } from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { useNow } from "../../../app/useNow";
import { Button } from "@/components/ui/button";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScrollerScrollable,
} from "@/components/ui/message-scroller";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { EmptyBlock, ErrorBlock, failToast } from "../../../shared/khung";
import { channelName } from "../inboxRules";
import { platformOf } from "../platform";
import { CommentThread } from "./CommentThread";
import { Composer } from "./Composer";
import { canOnPage, lastInbound, placeMessages, prependOlder, unseenOutgoing } from "./conversationRules";
import { MessageBubble, OutgoingBubble } from "./MessageBubble";
import { MESSAGE_PAGE, detailKey, detailQuery, idem, latestMessagesQuery, messagesKey } from "./messageWrites";
import { useOutbox } from "./Outbox";
import { PostCard } from "./PostCard";
import { PresenceLine, ThreadHeader } from "./ThreadHeader";

export interface ThreadProps {
  conversationId: string | undefined;
  /** Nút quay lại danh sách (chỉ hiện trên điện thoại). */
  back: ReactNode;
  /** Nút mở khung phải khi màn không đủ chỗ cho ba cột. */
  info: ReactNode;
}

export function Thread({ conversationId, back, info }: ThreadProps) {
  if (conversationId === undefined) {
    return (
      <div className="m-auto">
        <EmptyBlock icon={MessagesSquare} title="Chọn một hội thoại" text="Bấm một khách ở danh sách để xem tin." />
      </div>
    );
  }
  return <Conversation key={conversationId} id={conversationId} back={back} info={info} />;
}

function Conversation({ id, back, info }: { id: string; back: ReactNode; info: ReactNode }) {
  const detail = useQuery(detailQuery(id));
  const messages = useQuery(latestMessagesQuery(id));
  const grants = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) }).data?.grants;
  const d = detail.data;

  if (d === undefined) {
    return (
      <>
        <header className="flex min-h-14 items-center gap-2 border-b bg-background px-3 py-2">
          {back}
          {detail.isPending && <Skeleton className="h-9 w-48" />}
        </header>
        {detail.isError ? (
          <div className="m-auto">
            <ErrorBlock error={detail.error} what="hội thoại" onRetry={() => void detail.refetch()} />
          </div>
        ) : (
          <LoadingMessages />
        )}
      </>
    );
  }
  const channel = channelName(d.page);
  const canReply = canOnPage(grants ?? [], "conversation.reply", d.page.id);
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end">
      <ThreadHeader detail={d} channel={channel} canReply={canReply} back={back} info={info} />
      <PresenceLine conversationId={id} />
      {d.conversation.post !== undefined && <PostCard conversationId={id} post={d.conversation.post} />}
      {messages.data !== undefined ? (
        <Messages detail={d} page={messages.data} channel={channel} canReply={canReply} />
      ) : messages.isError ? (
        <div className="m-auto">
          <ErrorBlock error={messages.error} what="tin nhắn" onRetry={() => void messages.refetch()} />
        </div>
      ) : (
        <LoadingMessages />
      )}
      <Composer detail={d} channel={channel} canReply={canReply} />
    </MessageScrollerProvider>
  );
}

function Messages({
  detail,
  page,
  channel,
  canReply,
}: {
  detail: ConversationDetail;
  page: MessagePage;
  channel: string;
  canReply: boolean;
}) {
  const id = detail.conversation.id;
  const outgoing = unseenOutgoing(useOutbox(id), page.items);
  const now = useNow();
  const placed = useMemo(() => placeMessages(page.items, now), [page.items, now]);
  useMarkRead(detail, lastInbound(page.items)?.id);
  const pancake = `https://pancake.vn/${encodeURIComponent(detail.page.externalId)}`;

  const comment = detail.conversation.kind === "comment";
  if (placed.length === 0 && outgoing.length === 0) {
    return (
      <div className="flex flex-1 bg-muted">
        <div className="m-auto">
          <EmptyBlock
            icon={MessageSquare}
            title={comment ? "Chưa có bình luận nào" : "Chưa có tin nào"}
            text={comment ? "Bình luận của khách sẽ hiện ở đây." : "Tin của khách sẽ hiện ở đây."}
          />
        </div>
      </div>
    );
  }
  return (
    <MessageScroller className="min-h-0 flex-1 bg-muted">
      {/* Khung cuộn tự nhận focus: không để viền xanh to của trình duyệt, chỉ kẻ mảnh khi dùng bàn phím. */}
      <MessageScrollerViewport
        aria-label="Tin nhắn"
        className="outline-none focus-visible:ring-1 focus-visible:ring-input focus-visible:ring-inset"
      >
        {page.olderCursor !== undefined && <OlderButton id={id} cursor={page.olderCursor} />}
        <MessageScrollerContent className="justify-end gap-0 px-4 pb-4">
          {comment ? (
            <CommentThread
              conversationId={id}
              items={page.items}
              outgoing={outgoing}
              platform={platformOf(detail.page)}
              sendMode={detail.page.sendMode}
              channel={channel}
              pancake={pancake}
              canReply={canReply}
            />
          ) : (
            <>
              {placed.map((p) => (
                <MessageScrollerItem key={p.m.id} messageId={p.m.id} className="[contain-intrinsic-size:auto_4rem]">
                  <MessageBubble placed={p} channel={channel} pancake={pancake} canReply={canReply} />
                </MessageScrollerItem>
              ))}
              {outgoing.map((o) => (
                <MessageScrollerItem key={o.key} messageId={o.key}>
                  <OutgoingBubble o={o} />
                </MessageScrollerItem>
              ))}
            </>
          )}
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <JumpButton ids={page.items.filter((m) => m.direction === "in").map((m) => m.id)} />
    </MessageScroller>
  );
}

function OlderButton({ id, cursor }: { id: string; cursor: string }) {
  const qc = useQueryClient();
  const [loading, setLoading] = useState(false);
  const load = async () => {
    setLoading(true);
    try {
      const older = await unwrap(listMessages({ path: { id }, query: { before: cursor, limit: MESSAGE_PAGE } }));
      qc.setQueryData<MessagePage>(messagesKey(id), (p) => (p === undefined ? p : prependOlder(p, older)));
    } catch (e) {
      failToast("Chưa tải được tin cũ", e);
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="flex justify-center pt-3">
      <Button variant="outline" size="sm" className="max-md:h-11" disabled={loading} onClick={() => void load()}>
        {loading && <Spinner />} Xem tin cũ hơn
      </Button>
    </div>
  );
}

/** Đang đọc ở trên: nút xuống cuối, kèm số tin khách nhắn từ lúc rời đáy. `ids`: tin của khách, cũ trước. */
function JumpButton({ ids }: { ids: readonly string[] }) {
  const { end: away } = useMessageScrollerScrollable();
  const newest = ids.at(-1);
  const [seen, setSeen] = useState(newest);
  if (!away && seen !== newest) setSeen(newest);
  const fresh = away && seen !== newest ? ids.length - 1 - ids.lastIndexOf(seen ?? "") : 0;
  return (
    <MessageScrollerButton
      size="sm"
      variant={fresh > 0 ? "default" : "outline"}
      className={cn(
        "shadow-md max-md:h-11",
        fresh > 0 && "bg-primary text-primary-foreground hover:bg-primary/80 hover:text-primary-foreground",
      )}
    >
      <ArrowDown /> {fresh > 0 ? `${String(fresh)} tin mới` : "Xuống cuối"}
    </MessageScrollerButton>
  );
}

const onVisible = (cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  return () => {
    document.removeEventListener("visibilitychange", cb);
  };
};
const isVisible = () => document.visibilityState === "visible";

/** Đánh dấu đã đọc tới tin `last` khi thật sự đang nhìn thấy nó: tab đang mở và khung chat ở đáy. */
function useMarkRead(detail: ConversationDetail, last: string | undefined) {
  const qc = useQueryClient();
  const { end: away } = useMessageScrollerScrollable();
  const visible = useSyncExternalStore(onVisible, isVisible);
  const { id, unreadCount } = detail.conversation;
  /** Lần đã hỏng: không gửi mãi cùng một yêu cầu. */
  const gaveUp = useRef("");
  const { run, pending } = useWriteAction(async (key, b: { id: string; upToMessageId: string }) => {
    await unwrap(
      markConversationRead({ path: { id: b.id }, body: { upToMessageId: b.upToMessageId }, headers: idem(key) }),
    );
    qc.setQueryData<ConversationDetail>(detailKey(b.id), (d) =>
      d === undefined ? d : { ...d, conversation: { ...d.conversation, unreadCount: 0 } },
    );
  });
  useEffect(() => {
    const attempt = `${last ?? ""}:${String(unreadCount)}`;
    if (pending || away || !visible || unreadCount === 0 || last === undefined || gaveUp.current === attempt) return;
    void run({ id, upToMessageId: last }).then((r) => {
      if (!r.ok) gaveUp.current = attempt;
      void qc.invalidateQueries({ queryKey: detailKey(id) });
    });
  }, [away, visible, unreadCount, last, id, pending, run, qc]);
}

function LoadingMessages() {
  return (
    <div role="status" aria-label="Đang tải tin" className="flex flex-1 flex-col justify-end gap-4 bg-muted p-4">
      <Skeleton className="h-10 w-3/5 rounded-xl bg-background" />
      <Skeleton className="h-16 w-1/2 self-end rounded-xl bg-background" />
      <Skeleton className="h-10 w-2/5 rounded-xl bg-background" />
      <Skeleton className="h-10 w-3/5 self-end rounded-xl bg-background" />
    </div>
  );
}
