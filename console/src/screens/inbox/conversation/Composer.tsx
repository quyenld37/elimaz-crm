// Ô soạn dính đáy khung hội thoại (Task 725, mẫu src/mau1812/ChatScreen.tsx; chức năng từ màn cũ 41cddb47 Composer,
// TemplateMenu):
// - Theo chính sách gửi của getConversation: khóa ô gõ (không ẩn) kèm câu lý do; đồng hồ "Còn … để trả lời" khi có hạn;
//   Page có thẻ Human Agent sau 24 giờ: nút "Trả lời (nhân viên)", gửi kèm humanAgent. Zalo quá 7 ngày: lối OA Manager.
// - Gõ "/" (hay bấm "Tin mẫu") mở danh sách mẫu; chọn → renderReplyTemplate điền biến → chữ vào ô để sửa, không gửi luôn.
//   Đang mở danh sách: ↑ ↓ chọn, Enter chèn, Esc đóng.
// - "Ảnh": tải lên kho tệp (mục đích chat_outgoing), chờ ready, mỗi ảnh một tin attachmentFileId.
// - Máy tính: Enter gửi, Shift + Enter xuống dòng; con trỏ thô (điện thoại): Enter xuống dòng, gửi bằng nút.
// - Hội thoại comment: chọn "Trả lời công khai" / "Nhắn riêng" dưới comment thì ô soạn hiện "↳ … cho comment …" (✕ bỏ),
//   gửi bằng replyToComment / sendPrivateReply.
import { useQuery } from "@tanstack/react-query";
import { ImagePlus, Lock, MessageSquareText, SendHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  listReplyTemplates,
  replyToComment,
  sendPrivateReply,
  type ConversationDetail,
  type ReplyTemplate,
} from "../../../api";
import { errorMessage, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { OneLine } from "../../../shared/khung";
import { IMAGE_ACCEPT } from "../../products/imageRules";
import { useUploads, type UploadOptions } from "../../products/useUpload";
import type { ReplyTarget } from "./Messages";
import { composerPolicy, OA_MANAGER_URL, TEXT_NO_REPLY, zaloWindow } from "./conversationRules";
import { idem, sendErrorText, useRenderTemplate, useSendMessage } from "./messageWrites";

/** Mục đích tệp của ảnh nhân viên gửi khách (máy chủ: conversation.OutgoingImagePurpose, Task 156). */
export const CHAT_IMAGE_PURPOSE = "chat_outgoing";
const TEXT_MAX = 2000;

/** Chữ sau "/" khi ô gõ đang là lệnh chọn mẫu ("/xin" → "xin"); null khi không phải. */
export function slashQuery(text: string): string | null {
  const m = /^\/(\S{0,64})$/u.exec(text);
  return m === null ? null : (m[1] ?? "");
}

function coarsePointer(): boolean {
  try {
    return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
}

const SNIPPET_MAX = 40;
const snippet = (t: string) => {
  const one = t.replace(/\s+/gu, " ").trim();
  return one.length > SNIPPET_MAX ? `${one.slice(0, SNIPPET_MAX)}…` : one;
};

function Templates(p: {
  items: readonly ReplyTemplate[];
  active: number;
  pending: boolean;
  error: unknown;
  pageName: string;
  onPick: (t: ReplyTemplate) => void;
}) {
  return (
    <div
      role="listbox"
      aria-label="Mẫu trả lời"
      className="flex max-h-60 flex-col overflow-y-auto rounded-md border bg-popover p-1"
    >
      {p.pending && <p className="px-2 py-1.5 text-xs text-muted-foreground">Đang tìm mẫu…</p>}
      {p.error !== null && (
        <p className="px-2 py-1.5 text-xs text-destructive" role="alert">
          {errorMessage(p.error)}
        </p>
      )}
      {!p.pending && p.error === null && p.items.length === 0 && (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          Không có mẫu nào khớp. Quản lý tạo mẫu ở Cài đặt hộp chat.
        </p>
      )}
      {p.items.map((t, i) => (
        <Button
          key={t.id}
          variant="ghost"
          role="option"
          aria-selected={i === p.active}
          tabIndex={-1}
          className="h-auto min-w-0 flex-col items-start gap-0 rounded-sm px-2 py-1.5 text-left font-normal whitespace-normal aria-selected:bg-accent"
          onMouseDown={(e) => {
            e.preventDefault();
          }}
          onClick={() => {
            p.onPick(t);
          }}
        >
          <span className="flex w-full items-center gap-2">
            <b>{`/${t.shortcut}`}</b>
            <span className="text-xs text-muted-foreground">{t.pageId === undefined ? "mọi Page" : p.pageName}</span>
          </span>
          <OneLine text={t.body} className="w-full text-xs text-muted-foreground" />
        </Button>
      ))}
    </div>
  );
}

export interface ComposerProps {
  detail: ConversationDetail;
  canReply: boolean;
  nowMs: number;
  onTyping: (typing: boolean) => void;
  onSent: () => void;
  target: ReplyTarget | null;
  onClearTarget: () => void;
  uploadOptions?: UploadOptions;
}

export function Composer({
  detail,
  canReply,
  nowMs,
  onTyping,
  onSent,
  target,
  onClearTarget,
  uploadOptions,
}: ComposerProps) {
  const conversationId = detail.conversation.id;
  const pageId = detail.page.id;
  const commentConv = detail.conversation.kind === "comment";
  const readOnly = detail.page.sendMode === "read_only";
  const toComment = commentConv && target !== null;
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const [menuClosed, setMenuClosed] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const policy = composerPolicy(detail, canReply, nowMs);
  const send = useSendMessage();
  const sendImage = useSendMessage();
  const render = useRenderTemplate();
  const uploads = useUploads({ ...uploadOptions, purpose: CHAT_IMAGE_PURPOSE });
  const pub = useWriteAction((key, b: { id: string; commentId: string; text: string }) =>
    unwrap(
      replyToComment({
        path: { id: b.id },
        body: { commentMessageId: b.commentId, text: b.text },
        headers: idem(key),
      }),
    ),
  );
  const priv = useWriteAction((key, b: { id: string; commentId: string; text: string }) =>
    unwrap(
      sendPrivateReply({
        path: { id: b.id },
        body: { commentMessageId: b.commentId, text: b.text },
        headers: idem(key),
      }),
    ),
  );
  const writeTarget = target?.mode === "private" ? priv : pub;
  const targetLocked = !canReply || readOnly;

  const q = policy.locked || menuClosed || toComment ? null : slashQuery(text);
  const templates = useQuery({
    queryKey: queryKey("conversation.templates", pageId, q),
    queryFn: () => unwrap(listReplyTemplates({ query: { q: q ?? "", pageId } })),
    enabled: q !== null,
  });
  const items = templates.data?.items ?? [];
  const menuOpen = q !== null;

  const onSentRef = useRef(onSent);
  useEffect(() => {
    onSentRef.current = onSent;
  });

  // Ảnh đã xử lý xong: gửi lần lượt, mỗi ảnh một tin (mỗi dòng một lần, kể cả khi effect chạy lại).
  const humanAgent = !policy.locked && policy.humanAgent;
  const { items: ups, update, dismiss } = uploads;
  const ready = ups.find((u) => u.phase === "ready");
  const handled = useRef(new Set<string>());
  useEffect(() => {
    const fileId = ready?.fileId;
    if (ready === undefined || fileId === undefined || sendImage.pending) return;
    const { key } = ready;
    if (handled.current.has(key)) return;
    handled.current.add(key);
    update(key, { phase: "attaching" });
    void sendImage
      .run({
        conversationId,
        req: {
          attachmentFileId: fileId,
          ...(humanAgent ? { humanAgent: true } : {}),
        },
      })
      .then((r) => {
        if (r.ok) {
          dismiss(key);
          onSentRef.current();
        } else update(key, { phase: "failed", message: sendErrorText(r.error) });
      });
  }, [ready, sendImage, update, dismiss, conversationId, humanAgent]);

  const submit = async () => {
    const t = text.trim();
    if (toComment) {
      if (targetLocked || t === "" || writeTarget.pending) return;
      pub.reset();
      priv.reset();
      const r = await writeTarget.run({
        id: conversationId,
        commentId: target.m.id,
        text: t,
      });
      if (r.ok) {
        setText("");
        onClearTarget();
        onTyping(false);
        onSentRef.current();
      }
      return;
    }
    if (policy.locked || t === "" || send.pending) return;
    const r = await send.run({
      conversationId,
      req: { text: t, ...(humanAgent ? { humanAgent: true } : {}) },
    });
    if (r.ok) {
      setText("");
      onTyping(false);
    }
    // Lỗi chính sách (409 send_not_allowed, channel_read_only): tải lại để ô gõ hiện đúng lý do mới.
    onSentRef.current();
  };
  const pick = async (tpl: ReplyTemplate) => {
    setMenuClosed(true);
    const r = await render.run({ templateId: tpl.id, conversationId });
    if (r.ok) setText(r.data.text.slice(0, TEXT_MAX));
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menuOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = items.length;
        if (n > 0) setActive((active + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMenuClosed(true);
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const t = items[Math.min(active, items.length - 1)];
        if (t !== undefined) void pick(t);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !coarsePointer()) {
      e.preventDefault();
      void submit();
    }
  };

  const sendLabel = toComment
    ? target.mode === "public"
      ? "Gửi trả lời"
      : "Gửi tin riêng"
    : humanAgent
      ? "Trả lời (nhân viên)"
      : "Gửi";
  const err = toComment ? writeTarget.error : (send.error ?? render.error);
  const replyLocked = toComment ? targetLocked : policy.locked;
  const sending = toComment ? writeTarget.pending : send.pending;
  const zalo = toComment ? null : zaloWindow(detail, nowMs);
  const oaManager = !toComment && policy.locked && policy.oaManager === true;
  const clock =
    zalo !== null || toComment || policy.locked || policy.clock === null
      ? ""
      : policy.humanAgent
        ? `Còn ${policy.clock}`
        : `Còn ${policy.clock} để trả lời`;

  if (commentConv && target === null)
    return (
      <div className="border-t bg-background px-4 py-3 text-xs text-muted-foreground">
        Trả lời khách bằng &quot;Trả lời công khai&quot; hoặc &quot;Nhắn riêng&quot; dưới từng comment.
      </div>
    );

  return (
    <div className="flex flex-col gap-2 border-t bg-background p-3">
      {clock !== "" && (
        <span className={cn("self-end text-xs", humanAgent ? "font-semibold text-st-red-fg" : "text-muted-foreground")}>
          {clock}
        </span>
      )}
      {toComment && (
        <div className="flex items-center gap-1 rounded-md bg-muted px-2 text-xs">
          <OneLine
            className="flex-1"
            text={`↳ ${target.mode === "public" ? "Trả lời công khai" : "Nhắn riêng"} cho comment “${snippet(target.m.body ?? "")}”`}
          />
          <Button variant="ghost" size="icon-sm" aria-label="Bỏ trả lời comment này" onClick={onClearTarget}>
            <X />
          </Button>
        </div>
      )}
      {zalo !== null && (
        <p className={cn("text-xs", zalo.paid ? "text-st-amber-fg" : "text-muted-foreground")}>{zalo.text}</p>
      )}
      {menuOpen && (
        <Templates
          items={items}
          active={Math.min(active, Math.max(items.length - 1, 0))}
          pending={templates.isPending}
          error={templates.error}
          pageName={detail.page.name}
          onPick={(t) => void pick(t)}
        />
      )}
      {oaManager && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border p-2.5 text-sm">
          <span className="flex-1">{policy.title}</span>
          <Button asChild size="sm">
            <a href={OA_MANAGER_URL} target="_blank" rel="noreferrer noopener">
              Trả lời trong OA Manager
            </a>
          </Button>
        </div>
      )}
      {replyLocked && !oaManager && (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Lock aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          <span>
            {toComment ? (
              <b className="font-semibold text-foreground">
                {!canReply ? TEXT_NO_REPLY : "Chỉ xem: CRM không gửi gì ra Facebook."}
              </b>
            ) : (
              policy.locked && (
                <>
                  <b className="font-semibold text-foreground">{policy.title}</b>
                  {policy.more !== undefined && ` ${policy.more}`}
                </>
              )
            )}
          </span>
        </p>
      )}
      {humanAgent && !toComment && (
        <p className="text-xs">
          Đã quá 24 giờ. Page được Meta cấp thẻ <b>Human Agent</b>: nhân viên tự trả lời được trong 7 ngày từ tin cuối
          của khách. Không dùng cho tin tự động, mẫu nhắc lại.
        </p>
      )}
      {ups.length > 0 && (
        <ul aria-label="Ảnh đang gửi" className="flex flex-col gap-1 text-xs">
          {ups.map((u) => (
            <li key={u.key} className="flex items-center gap-2 rounded-md border px-2 py-1">
              <OneLine text={u.name} className="flex-1" />
              {u.phase === "failed" ? (
                <>
                  <span className="text-destructive">{u.message}</span>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      dismiss(u.key);
                    }}
                  >
                    Bỏ
                  </Button>
                </>
              ) : (
                <span className="text-st-amber-fg">{u.phase === "attaching" ? "Đang gửi…" : "Đang tải ảnh lên…"}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {!oaManager && (
        <>
          {!toComment && !replyLocked && (
            <OneLine className="text-xs text-muted-foreground" text={`Trả lời từ ${detail.page.name}`} />
          )}
          <Textarea
            className="max-h-40 min-h-16 resize-none"
            aria-label={
              toComment ? (target.mode === "public" ? "Trả lời công khai" : "Nhắn riêng") : "Nội dung trả lời"
            }
            placeholder={
              toComment
                ? target.mode === "public"
                  ? "Trả lời hiện dưới comment trên Page…"
                  : "Tin riêng tới hộp thư của khách…"
                : policy.locked
                  ? "Nhắn cho khách…"
                  : "Nhập tin nhắn… (Enter để gửi, / để chọn tin mẫu)"
            }
            disabled={replyLocked}
            maxLength={toComment ? (target.mode === "public" ? 8000 : 2000) : TEXT_MAX}
            rows={2}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setMenuClosed(false);
              setActive(0);
              onTyping(e.target.value !== "");
            }}
            onKeyDown={onKey}
          />
          <div className="flex items-center gap-1">
            {!toComment && (
              <>
                <Input
                  ref={fileRef}
                  type="file"
                  accept={IMAGE_ACCEPT}
                  multiple
                  hidden
                  aria-label="Chọn ảnh gửi khách"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    if (files.length > 0) uploads.add(files);
                    e.target.value = "";
                  }}
                />
                <Button variant="ghost" size="sm" disabled={policy.locked} onClick={() => fileRef.current?.click()}>
                  <ImagePlus />
                  Ảnh
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={policy.locked}
                  onClick={() => {
                    setText("/");
                    setMenuClosed(false);
                    setActive(0);
                  }}
                >
                  <MessageSquareText />
                  Tin mẫu
                </Button>
              </>
            )}
            <Button
              size="sm"
              className="ml-auto"
              disabled={replyLocked || sending || text.trim() === ""}
              onClick={() => void submit()}
            >
              <SendHorizontal />
              {sendLabel}
            </Button>
          </div>
        </>
      )}
      {err !== null && (
        <p className="text-xs text-destructive" role="alert">
          {sendErrorText(err)}
        </p>
      )}
    </div>
  );
}
