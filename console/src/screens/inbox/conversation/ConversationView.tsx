// Cột giữa của /inbox/:conversationId (Task 175; mockup docs/mockups/m4/hoi-thoai.html trạng thái A–D; Task 621 theo
// ux-2911/hop-chat.html; ux-0312 C-e, C-h). Đầu hội thoại: tên khách đủ chỗ, dưới là một dòng "kênh · Page · người phụ
// trách" (không còn chip tài khoản; "An đang xem" chỉ hiện khi có người), nút "Nhận" khi chưa ai nhận, trạng thái là nút
// nhỏ "Đang mở ▾" mở menu (C3). Điện thoại: không còn thanh trên riêng, nút ‹ nằm trong đầu hội thoại. Comment: thẻ bài viết gọn dưới đầu. Dòng tin cuộn riêng; ô
// gõ dính đáy (C7). Điện thoại: màn riêng, nút "‹" về danh sách (giữ bộ lọc), nút ⓘ mở thẻ khách trượt từ dưới (C9, HV02).
// Chi tiết hội thoại tải lại khi có báo hiệu conversation.changed của nó. "Giao cho…" và thẻ khách ở khung bên phải.
import { ChevronLeftIcon } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  claimConversation,
  getConversation,
  getMe,
  setConversationStatus,
  type ConversationStatus,
  type PresenceState,
} from "../../../api";
import { errorMessage, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey, type RealtimeMeta } from "../../../app/queryClient";
import type { UploadOptions } from "../../products/useUpload";
import { useNow } from "../../live/LivePage";
import { STATUS_OPTIONS } from "../inboxRules";
import { Composer } from "./Composer";
import { TagBar } from "./TagBar";
import { canOnPage } from "./conversationRules";
import type { ReplyTarget } from "./MessageBubble";
import { MessageList } from "./MessageList";
import { PostCard } from "./PostCard";
import { detailKey, idem, refreshConversation } from "./messageWrites";
import { PresenceBar } from "./PresenceBar";
import { usePresenceHeartbeat } from "./usePresenceHeartbeat";
import "./conversation.css";
import { initial } from "../inboxRules";
import { ActionMenu, Button, ShadButton } from "../../../ui";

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

const STATUSES = STATUS_OPTIONS.filter((o): o is [ConversationStatus, string] => o[0] !== "all");

export interface ConversationViewProps {
  conversationId: string;
  backTo: string;
  /** Mở thẻ khách (tấm trượt trên màn hẹp, C9). */
  onInfo?: () => void;
  uploadOptions?: UploadOptions;
}

export function ConversationView({ conversationId, backTo, onInfo, uploadOptions }: ConversationViewProps) {
  const qc = useQueryClient();
  const nowMs = useNow(30_000);
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const meta: RealtimeMeta = { realtimeEntity: conversationId };
  const q = useQuery({
    queryKey: detailKey(conversationId),
    queryFn: () => unwrap(getConversation({ path: { id: conversationId } })),
    meta,
  });
  const [presence, onTyping] = usePresenceState();
  usePresenceHeartbeat(conversationId, presence);
  const [target, setTarget] = useState<ReplyTarget | null>(null);

  const claim = useWriteAction((key, b: { id: string }) =>
    unwrap(claimConversation({ path: { id: b.id }, headers: idem(key) })),
  );
  const status = useWriteAction((key, b: { id: string; status: ConversationStatus; expectedVersion: number }) =>
    unwrap(
      setConversationStatus({
        path: { id: b.id },
        body: { status: b.status, expectedVersion: b.expectedVersion },
        headers: idem(key),
      }),
    ),
  );
  const refresh = () => {
    refreshConversation(qc, conversationId);
  };

  const back = (
    <ShadButton asChild variant="outline" size="icon" className="ibtn only-phone">
      <Link to={backTo} aria-label="Về danh sách hội thoại">
        <ChevronLeftIcon aria-hidden="true" />
      </Link>
    </ShadButton>
  );
  if (q.isPending)
    return (
      <div className="pane-h">
        {back}
        <span className="muted">Đang mở hội thoại…</span>
      </div>
    );
  if (q.isError)
    return (
      <>
        <div className="pane-h">{back}</div>
        <div className="pane-b">
          <div className="box box-err" role="alert">
            {errorMessage(q.error)}
          </div>
        </div>
      </>
    );

  const d = q.data;
  const c = d.conversation;
  const grants = me.data?.grants ?? [];
  const meId = me.data?.userId ?? "";
  const canReply = canOnPage(grants, "conversation.reply", c.pageId);
  const readOnly = d.page.sendMode === "read_only";
  const who =
    c.assignee === undefined
      ? "Chưa ai nhận"
      : c.assignee.id === meId
        ? "Bạn phụ trách"
        : `${c.assignee.name} phụ trách`;
  const err = claim.error ?? status.error;
  const statusLabel = STATUSES.find(([k]) => k === c.status)?.[1] ?? "";

  return (
    <div className="conv" data-conversation={conversationId}>
      <div className="th">
        {back}
        <span className="av" aria-hidden="true">
          {initial(c.customer.name)}
        </span>
        <div className="th-t">
          <b className="ellip">{c.customer.name}</b>
          <span className="th-sub xs muted">
            <span className="ellip">
              {`${c.kind === "comment" ? "Comment" : d.page.channel === "zalo" ? "Zalo" : "Messenger"} · ${d.page.name} · ${who}`}
            </span>
            <PresenceBar conversationId={conversationId} meId={meId} />
          </span>
        </div>
        {canReply && c.assignee === undefined && (
          <Button
            variant="secondary"
            disabled={claim.pending}
            onClick={() => void claim.run({ id: conversationId }).then(refresh)}
          >
            Nhận xử lý
          </Button>
        )}
        {canReply && (
          <ActionMenu
            label="Trạng thái hội thoại"
            triggerText={statusLabel}
            disabled={status.pending}
            items={STATUSES.map(([k, label]) => ({
              label,
              current: k === c.status,
              onSelect: () => {
                if (k !== c.status)
                  void status.run({ id: conversationId, status: k, expectedVersion: c.version }).then(refresh);
              },
            }))}
          />
        )}
        {onInfo !== undefined && (
          <ShadButton
            variant="outline"
            size="icon"
            type="button"
            className="ibtn only-narrow size-tap rounded-r border-rule bg-paper"
            aria-label="Thông tin khách"
            onClick={onInfo}
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 11v5M12 8h.01" />
            </svg>
          </ShadButton>
        )}
      </div>
      {err !== null && (
        <p className="small err-text conv-err" role="alert">
          {errorMessage(err)}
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
        key={conversationId}
        detail={d}
        canReply={canReply}
        nowMs={nowMs}
        onTyping={onTyping}
        onSent={refresh}
        target={target}
        onClearTarget={() => {
          setTarget(null);
        }}
        {...(uploadOptions === undefined ? {} : { uploadOptions })}
      />
    </div>
  );
}
