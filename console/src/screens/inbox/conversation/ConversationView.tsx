// Cột giữa của /inbox/:conversationId (Task 725, mẫu src/mau1812/ChatScreen.tsx Thread; chức năng từ màn cũ 41cddb47
// ConversationView, PresenceBar, PostCard, TagBar):
// - Đầu: ‹ về danh sách (điện thoại, giữ bộ lọc), ảnh chữ cái + dấu nền tảng, tên khách, dòng "kênh · Page · ai đang
//   xem"; viên người phụ trách; nút trạng thái "Đang mở ▾"; ⓘ mở thẻ khách khi màn hẹp hơn xl.
// - Comment: thẻ bài viết gọn dưới đầu. Dòng tin cuộn riêng; thanh nhãn nhanh và ô soạn dính đáy.
// - Chi tiết tải lại khi có báo hiệu conversation.changed của nó; "ai đang xem" tự tải mỗi 15 giây.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, Info } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  getAttachmentUrl,
  getConversation,
  getMe,
  getPresence,
  listConversationTags,
  setConversationStatus,
  type ChatPostRef,
  type ConversationStatus,
  type ConversationTag,
  type PresenceState,
} from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey, type RealtimeMeta } from "../../../app/queryClient";
import { shortTime } from "../../../app/time";
import { useNow } from "../../../app/useNow";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "cn";
import { ErrorBlock, LoadingLines, OneLine, type Hue } from "../../../shared/khung";
import { STATUS_OPTIONS, tagHue } from "../inboxRules";
import { Initials } from "../parts";
import { PLATFORM_LABEL, platformOf } from "../platform";
import { useTagWrite } from "../tagWrite";
import { AssigneePill } from "./AssigneePill";
import { Composer } from "./Composer";
import { MessageList, type ReplyTarget } from "./Messages";
import { canOnPage } from "./conversationRules";
import { detailKey, idem, presenceKey, refreshConversation } from "./messageWrites";
import { usePresenceHeartbeat } from "./usePresenceHeartbeat";

/** Thôi gõ bao lâu thì nhịp tim về "đang xem". */
const TYPING_IDLE_MS = 5_000;

/** "đang xem" ↔ "đang trả lời": gõ chữ → typing, thôi gõ 5 giây (hay ô trống, đã gửi) → viewing. */
function usePresenceState(): [PresenceState, (typing: boolean) => void] {
  const [state, setState] = useState<PresenceState>("viewing");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const onTyping = (typing: boolean) => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    if (!typing) {
      setState("viewing");
      return;
    }
    setState("typing");
    timer.current = setTimeout(() => {
      setState("viewing");
    }, TYPING_IDLE_MS);
  };
  return [state, onTyping];
}

const VERB: Readonly<Record<PresenceState, string>> = {
  viewing: "đang xem",
  typing: "đang trả lời…",
  drafting_order: "đang lên đơn",
};
const PRESENCE_POLL_MS = 15_000;

/** Người khác đang mở hội thoại: người đầu, còn lại "+N" (đủ tên khi rê chuột). Không hiện chính mình. */
function Presence({ conversationId, meId }: { conversationId: string; meId: string }) {
  const meta: RealtimeMeta = { realtimeEntity: conversationId };
  const q = useQuery({
    queryKey: presenceKey(conversationId),
    queryFn: () => unwrap(getPresence({ path: { id: conversationId } })),
    meta,
    refetchInterval: PRESENCE_POLL_MS,
  });
  const others = (q.data?.items ?? []).filter((p) => p.userId !== meId);
  const first = others[0];
  if (first === undefined) return null;
  const line = (p: (typeof others)[number]) => `${p.displayName} ${VERB[p.state]}`;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span role="status" tabIndex={0} className="flex min-w-0 items-center gap-1 text-st-green-fg">
            <OneLine text={line(first)} />
            {others.length > 1 && <span className="shrink-0">+{others.length - 1}</span>}
          </span>
        </TooltipTrigger>
        <TooltipContent className="whitespace-pre-line">{others.map(line).join("\n")}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Đường ảnh hết hạn sau 5 phút: lấy lại sau 4 phút. */
const IMAGE_STALE_MS = 4 * 60_000;

/** Thẻ bài viết của hội thoại comment: ảnh bài (công khai, nạp ngay), một dòng trích bài, "Xem bài". */
function PostCard({ conversationId, post }: { conversationId: string; post: ChatPostRef }) {
  const fileId = post.imageFileId;
  const img = useQuery({
    queryKey: queryKey("conversation", "post-image", conversationId, fileId),
    queryFn: () =>
      unwrap(
        getAttachmentUrl({
          path: { id: conversationId, fileId: fileId ?? "" },
        }),
      ),
    enabled: fileId !== undefined,
    staleTime: IMAGE_STALE_MS,
    refetchInterval: IMAGE_STALE_MS,
  });
  const lead =
    post.postedAt === undefined ? "Bình luận trên bài này" : `Bình luận trên bài đăng ${shortTime(post.postedAt)}`;
  const snippet = post.snippet === undefined || post.snippet === "" ? "Bài viết trên Page" : post.snippet;
  return (
    <div className="flex items-center gap-2.5 border-b bg-background px-4 py-2">
      {img.isSuccess ? (
        <img className="size-10 shrink-0 rounded-md border object-cover" src={img.data.url} alt="Ảnh bài" />
      ) : (
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-md bg-muted text-xs text-muted-foreground"
        >
          Bài
        </span>
      )}
      <OneLine text={`${lead}: “${snippet}”`} className="flex-1 text-sm text-muted-foreground" />
      {post.permalink !== undefined && (
        <Button asChild variant="link" size="sm">
          <a href={post.permalink} target="_blank" rel="noopener noreferrer">
            Xem bài
          </a>
        </Button>
      )}
    </div>
  );
}

/** Chấm màu của nhãn trên thanh nhãn nhanh (lớp tĩnh để Tailwind sinh). */
const DOT: Readonly<Record<Hue, string>> = {
  gray: "text-st-gray-fg",
  blue: "text-st-blue-fg",
  amber: "text-st-amber-fg",
  green: "text-st-green-fg",
  red: "text-st-red-fg",
  violet: "text-st-violet-fg",
  orange: "text-st-orange-fg",
  cyan: "text-st-cyan-fg",
};

/** Số nhãn tối đa trên thanh nhãn nhanh; còn lại gắn ở tab Thông tin. */
export const MAX_QUICK_TAGS = 10;

/** Thanh nhãn nhanh dưới khung chat: nhãn đang gắn được tô; bấm để gắn hay gỡ. Chỉ người được trả lời mới thấy. */
function TagBar({ conversationId, tags }: { conversationId: string; tags: readonly ConversationTag[] }) {
  const qc = useQueryClient();
  const all = useQuery({
    queryKey: queryKey("conversation.tags", "list"),
    queryFn: () => unwrap(listConversationTags()),
  });
  const write = useTagWrite(conversationId);
  const sorted = [...(all.data?.items ?? [])].sort((a, b) => a.sort - b.sort);
  if (sorted.length === 0) return null;
  const items = sorted.slice(0, MAX_QUICK_TAGS);
  const more = sorted.length - items.length;
  const has = new Set(tags.map((t) => t.id));
  return (
    <div
      role="group"
      aria-label="Gắn nhãn nhanh"
      className="flex items-center gap-1.5 overflow-x-auto border-t bg-background px-3 py-2"
    >
      {items.map((t) => {
        const on = has.has(t.id);
        return (
          <Toggle
            key={t.id}
            size="sm"
            variant="outline"
            className="h-7 max-w-40 shrink-0 gap-1.5 px-2.5 text-xs"
            pressed={on}
            disabled={write.pending}
            onPressedChange={() => {
              void write.run({ tagId: t.id, on: !on }).then((r) => {
                if (r.ok)
                  void qc.invalidateQueries({
                    queryKey: detailKey(conversationId),
                  });
              });
            }}
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                <span
                  aria-hidden="true"
                  className={cn("size-1.5 shrink-0 rounded-full bg-current", DOT[tagHue(t.color)])}
                />,
              )}
            />
            <OneLine text={t.name} />
          </Toggle>
        );
      })}
      {more > 0 && (
        <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">+{more} nhãn ở tab Thông tin</span>
      )}
      {write.message !== null && (
        <span className="shrink-0 text-xs text-destructive" role="alert">
          {write.message}
        </span>
      )}
    </div>
  );
}

const STATUSES = STATUS_OPTIONS.filter((o): o is [ConversationStatus, string] => o[0] !== "all");
const isStatus = (v: string): v is ConversationStatus => STATUSES.some(([k]) => k === v);

export interface ConversationViewProps {
  conversationId: string;
  /** Đường về danh sách (kèm bộ lọc). */
  backTo: string;
  /** Mở thẻ khách khi màn hẹp hơn xl. */
  onInfo?: () => void;
}

export default function ConversationView({ conversationId, backTo, onInfo }: ConversationViewProps) {
  const qc = useQueryClient();
  const nowMs = useNow();
  const me = useQuery({
    queryKey: queryKey("identity.me"),
    queryFn: () => unwrap(getMe()),
  });
  const meta: RealtimeMeta = { realtimeEntity: conversationId };
  const q = useQuery({
    queryKey: detailKey(conversationId),
    queryFn: () => unwrap(getConversation({ path: { id: conversationId } })),
    meta,
  });
  const [presence, onTyping] = usePresenceState();
  usePresenceHeartbeat(conversationId, presence);
  const [target, setTarget] = useState<ReplyTarget | null>(null);
  const status = useWriteAction((key, b: { status: ConversationStatus; expectedVersion: number }) =>
    unwrap(
      setConversationStatus({
        path: { id: conversationId },
        body: { status: b.status, expectedVersion: b.expectedVersion },
        headers: idem(key),
      }),
    ),
  );
  const refresh = () => {
    refreshConversation(qc, conversationId);
  };

  const back = (
    <Button asChild variant="ghost" size="icon-sm" className="md:hidden">
      <Link to={backTo} aria-label="Về danh sách hội thoại">
        <ChevronLeft />
      </Link>
    </Button>
  );
  if (q.isPending)
    return (
      <div className="flex flex-col">
        <div className="flex items-center gap-2 border-b bg-background px-4 py-2.5">{back}</div>
        <LoadingLines rows={4} className="p-4" />
      </div>
    );
  if (q.isError)
    return (
      <div className="flex flex-col">
        <div className="flex items-center gap-2 border-b bg-background px-4 py-2.5">{back}</div>
        <ErrorBlock
          what="hội thoại"
          {...(q.error instanceof ApiError ? { requestId: q.error.requestId } : {})}
          onRetry={() => void q.refetch()}
        />
      </div>
    );

  const d = q.data;
  const c = d.conversation;
  const grants = me.data?.grants ?? [];
  const meId = me.data?.userId ?? "";
  const canReply = canOnPage(grants, "conversation.reply", c.pageId);
  const readOnly = d.page.sendMode === "read_only";
  const statusLabel = STATUSES.find(([k]) => k === c.status)?.[1] ?? "";
  const platform = platformOf(d.page);
  const sub = `${PLATFORM_LABEL[platform]}${c.kind === "comment" ? " · Bình luận" : ""} · ${d.page.name}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-conversation={conversationId}>
      <div className="flex items-center gap-2 border-b bg-background px-3 py-2.5 md:gap-3 md:px-4">
        {back}
        <Initials name={c.customer.name} platform={platform} className="hidden size-9 md:block" />
        <div className="flex min-w-0 flex-1 flex-col">
          <OneLine text={c.customer.name} className="font-semibold" />
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <OneLine text={sub} className="shrink" />
            <Presence conversationId={conversationId} meId={meId} />
          </span>
        </div>
        <AssigneePill detail={d} grants={grants} meId={meId} canReply={canReply} onChanged={refresh} />
        {canReply && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                disabled={status.pending}
                aria-label={`Trạng thái hội thoại: ${statusLabel}`}
              >
                {statusLabel}
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={c.status}
                onValueChange={(v) => {
                  if (isStatus(v) && v !== c.status)
                    void status.run({ status: v, expectedVersion: c.version }).then(refresh);
                }}
              >
                {STATUSES.map(([k, label]) => (
                  <DropdownMenuRadioItem key={k} value={k}>
                    {label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {onInfo !== undefined && (
          <Button variant="outline" size="icon-sm" className="xl:hidden" aria-label="Thông tin khách" onClick={onInfo}>
            <Info />
          </Button>
        )}
      </div>
      {status.message !== null && (
        <p className="border-b bg-st-red-bg px-4 py-1.5 text-xs text-st-red-fg" role="alert">
          {status.message}
        </p>
      )}
      {c.post !== undefined && <PostCard conversationId={conversationId} post={c.post} />}
      <MessageList
        ctx={{
          conversationId,
          canReply,
          readOnly,
          features: d.page.features,
          channel: d.page.channel,
          nowMs,
          onChanged: refresh,
          onReply: setTarget,
          target,
        }}
        unreadCount={c.unreadCount}
      />
      {canReply && <TagBar conversationId={conversationId} tags={c.tags} />}
      <Composer
        detail={d}
        canReply={canReply}
        nowMs={nowMs}
        onTyping={onTyping}
        onSent={refresh}
        target={target}
        onClearTarget={() => {
          setTarget(null);
        }}
      />
    </div>
  );
}
