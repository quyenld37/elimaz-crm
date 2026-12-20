// Dòng tin của hội thoại (Task 725, mẫu src/mau1812/ChatScreen.tsx Thread; chức năng từ màn cũ 41cddb47 MessageList,
// MessageBubble, AttachmentView, SendStatus, CommentActions, RevisionsPopover):
// - Trang tin mới nhất theo báo hiệu realtime; "Xem tin cũ hơn" tải trang trước, giữ chỗ đang đọc; gộp theo id. Mở hội
//   thoại ở tin mới nhất, tin mới tới cuộn theo khi đang ở đáy. Đánh dấu đã đọc tới tin mới nhất của khách.
// - Bong bóng: khách trái viền, shop phải nền primary; ghi chú nội bộ nền vàng viền đứt "Chỉ nhân viên thấy"; tin lấy từ
//   Facebook trước khi kết nối CRM nhạt, viền đứt; tin tự động, tin ngoài CRM ghi rõ; tin hệ thống là dòng giữa.
// - Comment: "Trả lời công khai · Nhắn riêng · Ẩn trên Page" (chọn đích cho ô soạn đáy), "Đã ẩn", "Khách đã sửa" (xem bản
//   trước), "Khách đã xóa" giữ nội dung cũ; trả lời công khai của shop lồng dưới comment.
// - Trạng thái gửi: đang gửi/đã gửi bằng chữ; không rõ, lỗi có Bỏ / Gửi lại (gửi lại tin "không rõ" hỏi lại trước).
// - Tệp: không nạp gì khi chưa bấm (đường có hạn 5 phút); tệp chỉ có link của kênh hiện thẳng, hết hạn → "Mở trên Pancake".
// Mọi chữ của khách là chữ React (04 mục 13).
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  discardMessage,
  getAttachmentUrl,
  hideComment,
  listMessageRevisions,
  listMessages,
  markConversationRead,
  resendMessage,
  unhideComment,
  type ChannelFeatures,
  type ChatAttachment,
  type ChatMessage,
} from "../../../api";
import { errorMessage, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { shortTime } from "../../../app/time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "cn";
import { ConfirmDialog, LoadingLines, OneLine } from "../../../shared/khung";
import {
  hiddenNote,
  isLong,
  lastInbound,
  mergeMessages,
  placeMessages,
  privateReplyLock,
  statusView,
  thousands,
} from "./conversationRules";
import { idem, latestMessagesQuery, MESSAGE_PAGE, sendErrorText } from "./messageWrites";

const hhmm = (iso: string) => shortTime(iso).split(" ")[0] ?? "";
const dayMonth = (iso: string) => shortTime(iso).split(" ")[1] ?? "";

/** Comment đang được trả lời ở ô soạn đáy: công khai hay nhắn riêng. */
export interface ReplyTarget {
  m: ChatMessage;
  mode: "public" | "private";
}

export interface BubbleContext {
  conversationId: string;
  onReply: (target: ReplyTarget) => void;
  target: ReplyTarget | null;
  canReply: boolean;
  readOnly: boolean;
  features: ChannelFeatures | undefined;
  /** Khóa kênh (facebook, zalo): chữ "gửi ngoài CRM" theo kênh. */
  channel?: string;
  nowMs: number;
  onChanged: () => void;
}

/** Người gửi của tin ra: tự động, ngoài CRM (Zalo: OA Manager), hay tên nhân viên. */
export function outWho(m: ChatMessage, channel?: string): string {
  if (m.origin === "automation") return m.senderName === undefined ? "Tự động" : `Tự động · ${m.senderName}`;
  if (channel === "zalo" && m.origin === "page_external") return "Gửi từ OA Manager";
  if (channel === "zalo" && m.origin === "own_echo_unmatched") return "Gửi qua Zalo (ngoài CRM)";
  if (m.origin === "page_external" || m.origin === "own_echo_unmatched") return "Gửi từ ứng dụng Meta (ngoài CRM)";
  return m.senderName ?? m.sender?.name ?? "";
}

type Look = "in" | "out" | "note" | "hist" | "auto" | "ext";
const BUBBLE: Record<Look, string> = {
  in: "rounded-bl-sm border bg-background",
  out: "rounded-br-sm bg-primary text-primary-foreground",
  note: "rounded-br-sm border border-dashed border-st-amber-line bg-st-amber-bg text-foreground",
  hist: "border border-dashed bg-muted text-muted-foreground",
  auto: "rounded-br-sm border border-primary bg-background text-foreground",
  ext: "rounded-br-sm border bg-muted text-foreground",
};

/** Nội dung một bong bóng; tin dài quá 8 dòng gọn lại, "Xem hết (n ký tự)" (HV22). */
function Body({ text, look, tag }: { text: string; look: Look; tag?: string }) {
  const [full, setFull] = useState(false);
  const long = isLong(text);
  return (
    <>
      <div
        className={cn(
          "rounded-2xl px-3.5 py-2 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap",
          BUBBLE[look],
        )}
      >
        {tag !== undefined && <span className="mb-0.5 block text-2xs font-semibold opacity-80">{tag}</span>}
        {long && !full ? (
          <span data-cat-chu className="line-clamp-8">
            {text}
          </span>
        ) : (
          text
        )}
      </div>
      {long && !full && (
        <Button
          variant="link"
          size="sm"
          className="h-auto p-0"
          onClick={() => {
            setFull(true);
          }}
        >
          Xem hết ({thousands(text.length)} ký tự)
        </Button>
      )}
    </>
  );
}

function Meta({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-1 text-2xs text-muted-foreground">{children}</div>;
}

type Loaded =
  { state: "idle" } | { state: "loading" } | { state: "ready"; url: string } | { state: "error"; text: string };

function useAttachmentUrl(conversationId: string, fileId: string | undefined) {
  const [s, setS] = useState<Loaded>({ state: "idle" });
  const load = () => {
    if (fileId === undefined || s.state === "loading") return;
    setS({ state: "loading" });
    unwrap(getAttachmentUrl({ path: { id: conversationId, fileId } })).then(
      (r) => {
        setS({ state: "ready", url: r.url });
      },
      (e: unknown) => {
        setS({ state: "error", text: errorMessage(e) });
      },
    );
  };
  return { s, load };
}

const KIND_TEXT: Readonly<Record<string, string>> = {
  video: "Video",
  audio: "Âm thanh",
  sticker: "Nhãn dán",
  file: "Tệp",
};
const BROKEN: Readonly<Record<string, string>> = {
  pending: "Đang tải tệp về CRM",
  blocked: "Không lấy được tệp: địa chỉ không thuộc máy chủ của kênh",
  unavailable: "Không lấy được tệp: kênh báo tệp không còn",
  too_large: "Không lấy được tệp: quá 25 MB",
  failed: "Không lấy được tệp từ kênh",
  expired: "Không lấy được tệp: quá hạn tải về",
};
const notReady = (a: ChatAttachment) => a.fileId === undefined || a.status in BROKEN;
const brokenText = (a: ChatAttachment) => BROKEN[a.status] ?? "Không lấy được tệp từ kênh";
/** Chỉ link https của kênh (không javascript:, data:, http:). */
const safeLink = (u: string | undefined) => (u?.startsWith("https://") === true ? u : undefined);
const GONE_TEXT: Readonly<Record<string, string>> = {
  image: "Ảnh đã hết hạn",
  sticker: "Nhãn dán đã hết hạn",
  video: "Video đã hết hạn",
};
const MEDIA = "max-h-90 max-w-full rounded-lg border bg-muted object-contain";

function Attachment({ conversationId, a, outgoing }: { conversationId: string; a: ChatAttachment; outgoing: boolean }) {
  const { s, load } = useAttachmentUrl(conversationId, a.fileId);
  const [gone, setGone] = useState(false);
  const who = outgoing ? "shop gửi" : "khách gửi";
  if (a.status === "link") {
    const url = safeLink(a.url);
    if (url === undefined || gone)
      return (
        <div role="note" className="flex flex-col gap-0.5 rounded-lg border border-dashed p-2.5 text-xs">
          <span className="font-semibold">{GONE_TEXT[a.type] ?? "Tệp đã hết hạn"}</span>
          <span className="text-muted-foreground">Kênh không còn giữ tệp này.</span>
          <a href="https://pancake.vn" target="_blank" rel="noreferrer noopener" className="text-primary underline">
            Mở trên Pancake
          </a>
        </div>
      );
    const label = `${a.type === "sticker" ? "Nhãn dán" : a.type === "video" ? "Video" : "Ảnh"} ${who}`;
    const onError = () => {
      setGone(true);
    };
    if (a.type === "image" || a.type === "sticker")
      return (
        <img
          className={a.type === "sticker" ? "size-24 object-contain" : MEDIA}
          src={url}
          alt={label}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={onError}
        />
      );
    if (a.type === "video")
      return <video className={MEDIA} src={url} controls preload="metadata" aria-label={label} onError={onError} />;
    if (a.type === "audio") return <audio src={url} controls preload="metadata" aria-label={label} onError={onError} />;
    return (
      <a href={url} target="_blank" rel="noreferrer noopener" className="text-sm text-primary underline">
        {a.name ?? "Mở tệp"}
      </a>
    );
  }
  if (a.type === "image") {
    const label = outgoing ? "Ảnh shop gửi" : "Ảnh khách gửi";
    if (s.state === "ready")
      return (
        <div className="flex flex-col items-start gap-1">
          <img className={MEDIA} src={s.url} alt={label} />
          <a href={s.url} target="_blank" rel="noreferrer noopener" className="text-xs text-primary underline">
            Xem cỡ thật
          </a>
        </div>
      );
    return (
      <div className="flex flex-col items-start gap-1">
        <Button
          variant="outline"
          className="h-24 w-48 border-dashed whitespace-normal"
          aria-label={`${label}, bấm để xem`}
          disabled={notReady(a) || s.state === "loading"}
          onClick={load}
        >
          {notReady(a) ? brokenText(a) : s.state === "loading" ? "Đang mở ảnh…" : "Bấm để xem ảnh"}
        </Button>
        {s.state === "error" && <span className="text-xs text-destructive">{s.text}</span>}
      </div>
    );
  }
  const name = a.name ?? KIND_TEXT[a.type] ?? "Tệp";
  const ext =
    /\.([A-Za-z0-9]{1,4})$/u.exec(name)?.[1]?.toUpperCase() ?? (KIND_TEXT[a.type] ?? "Tệp").slice(0, 4).toUpperCase();
  return (
    <div className="flex w-72 max-w-full items-center gap-2.5 rounded-lg border bg-background p-2 text-foreground">
      <span
        aria-hidden="true"
        className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-2xs font-semibold"
      >
        {ext}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <OneLine text={name} className="text-sm font-medium" />
        <span className="text-xs text-muted-foreground">
          {notReady(a)
            ? brokenText(a)
            : s.state === "ready"
              ? "Liên kết tải có hạn 5 phút"
              : (KIND_TEXT[a.type] ?? "Tệp")}
        </span>
        {s.state === "error" && <span className="text-xs text-destructive">{s.text}</span>}
      </span>
      {s.state === "ready" ? (
        <Button asChild variant="ghost" size="icon-sm" aria-label="Tải về">
          <a href={s.url} download={name}>
            <Download />
          </a>
        </Button>
      ) : (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Tải về"
          disabled={notReady(a) || s.state === "loading"}
          onClick={load}
        >
          <Download />
        </Button>
      )}
    </div>
  );
}

function Attachments(p: { conversationId: string; items: readonly ChatAttachment[]; outgoing: boolean }) {
  return (
    <>
      {p.items.map((a, i) => (
        <Attachment key={a.fileId ?? `l${String(i)}`} conversationId={p.conversationId} a={a} outgoing={p.outgoing} />
      ))}
    </>
  );
}

function SendStatus({ m, canReply, onChanged }: { m: ChatMessage; canReply: boolean; onChanged: () => void }) {
  const v = statusView(m);
  const [confirm, setConfirm] = useState(false);
  const resend = useWriteAction((key, b: { id: string }) =>
    unwrap(resendMessage({ path: { id: b.id }, headers: idem(key) })),
  );
  const discard = useWriteAction((key, b: { id: string }) =>
    unwrap(discardMessage({ path: { id: b.id }, headers: idem(key) })),
  );
  const busy = resend.pending || discard.pending;
  const doResend = async () => {
    setConfirm(false);
    if ((await resend.run({ id: m.id })).ok) onChanged();
  };
  const at = hhmm(m.sentAt);
  if (v === null) return <Meta>{at}</Meta>;
  if (v.kind === "line")
    return (
      <Meta>
        {at} ·{" "}
        <span className={v.tone === "ok" ? "text-st-green-fg" : v.tone === "wait" ? "text-st-amber-fg" : ""}>
          {v.text}
        </span>
        {v.note !== undefined && <span>· {v.note}</span>}
      </Meta>
    );
  const err = resend.error ?? discard.error;
  return (
    <>
      <div className="flex max-w-80 flex-col gap-1.5 rounded-lg border border-st-red-line bg-st-red-bg p-2.5 text-xs text-foreground">
        <span>
          <b className="text-st-red-fg">{v.title}</b> {v.text}
        </span>
        {v.warn !== undefined && <span>{v.warn}</span>}
        {canReply && (v.resend || v.discard) && (
          <div className="flex gap-2">
            {v.discard && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void discard.run({ id: m.id }).then((r) => {
                    if (r.ok) onChanged();
                  })
                }
              >
                Bỏ
              </Button>
            )}
            {v.resend && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  if (v.confirm) setConfirm(true);
                  else void doResend();
                }}
              >
                Gửi lại
              </Button>
            )}
          </div>
        )}
        {err !== null && (
          <span className="text-destructive" role="alert">
            {sendErrorText(err)}
          </span>
        )}
      </div>
      <Meta>{at}</Meta>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Gửi lại tin này?"
        text="CRM không rõ tin đã tới khách chưa. Gửi lại thì khách có thể nhận tin này hai lần. Xem trên điện thoại Page trước nếu được."
        confirmLabel="Vẫn gửi lại"
        busy={busy}
        onConfirm={() => void doResend()}
      />
    </>
  );
}

const LOCK_TEXT = {
  used: "Đã nhắn riêng 1 tin cho comment này. Facebook chỉ cho một tin; khách trả lời thì nhắn tiếp ở hộp thư.",
  expired: "Quá 7 ngày từ lúc comment: Facebook không cho nhắn riêng nữa.",
} as const;
const LOCK_SHORT = { used: "đã nhắn riêng", expired: "quá 7 ngày" } as const;

function CommentActions({ m, ctx }: { m: ChatMessage; ctx: BubbleContext }) {
  const hide = useWriteAction((key, b: { id: string; hidden: boolean }) =>
    unwrap(
      b.hidden
        ? unhideComment({ path: { id: b.id }, headers: idem(key) })
        : hideComment({ path: { id: b.id }, headers: idem(key) }),
    ),
  );
  const lock = privateReplyLock(m, ctx.nowMs);
  const on = (mode: ReplyTarget["mode"]) => ctx.target?.m.id === m.id && ctx.target.mode === mode;
  const link = "h-auto p-0 text-xs text-foreground aria-pressed:font-semibold aria-pressed:text-primary";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button
        variant="link"
        className={link}
        aria-pressed={on("public")}
        disabled={ctx.readOnly}
        onClick={() => {
          ctx.onReply({ m, mode: "public" });
        }}
      >
        Trả lời công khai
      </Button>
      {(ctx.features?.privateReply ?? true) && (
        <span className="flex items-center gap-1">
          <Button
            variant="link"
            className={link}
            aria-pressed={on("private")}
            disabled={ctx.readOnly || lock !== null}
            onClick={() => {
              ctx.onReply({ m, mode: "private" });
            }}
          >
            Nhắn riêng
          </Button>
          {lock !== null && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0} className="text-2xs text-muted-foreground">
                    ({LOCK_SHORT[lock]})<span className="sr-only"> {LOCK_TEXT[lock]}</span>
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-64">{LOCK_TEXT[lock]}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </span>
      )}
      {(ctx.features?.hideComment ?? true) && (
        <Button
          variant="link"
          className={link}
          disabled={ctx.readOnly || hide.pending}
          onClick={() =>
            void hide.run({ id: m.id, hidden: m.isHidden }).then((r) => {
              if (r.ok) ctx.onChanged();
            })
          }
        >
          {m.isHidden ? "Hiện lại trên Page" : "Ẩn trên Page"}
        </Button>
      )}
      {ctx.readOnly && (
        <span className="text-2xs text-muted-foreground">Page chỉ xem: CRM không gửi gì ra Facebook.</span>
      )}
      {hide.error !== null && (
        <span className="text-xs text-destructive" role="alert">
          {sendErrorText(hide.error)}
        </span>
      )}
    </div>
  );
}

const REV_SOURCE: Readonly<Record<string, string>> = {
  customer: "bản của khách",
  staff: "nhân viên",
  page_external: "ngoài CRM",
  automation: "tự động",
};

/** Lịch sử sửa của comment: thu gọn, bấm "Xem bản trước" mới tải. */
function Revisions({ m }: { m: ChatMessage }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: queryKey("conversation.revisions", m.id, m.editedCount),
    queryFn: () => unwrap(listMessageRevisions({ path: { id: m.id } })),
    enabled: open,
  });
  const items = (q.data?.items ?? []).filter((r) => r.body !== undefined && r.body !== m.body);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="link" className="h-auto p-0 text-2xs">
          Xem bản trước
        </Button>
      </PopoverTrigger>
      <PopoverContent className="flex max-h-80 w-80 flex-col gap-2 overflow-y-auto text-sm">
        {q.isPending && <span className="text-xs text-muted-foreground">Đang tải lịch sử sửa…</span>}
        {q.isError && (
          <span className="text-xs text-destructive" role="alert">
            {errorMessage(q.error)}
          </span>
        )}
        {q.isSuccess && (
          <ul aria-label="Lịch sử sửa" className="flex flex-col gap-2">
            <li className="flex flex-col">
              <span className="text-2xs text-muted-foreground">bản hiện tại</span>
              <span className="wrap-anywhere whitespace-pre-wrap">{m.body ?? ""}</span>
            </li>
            {items.map((r, i) => (
              <li key={`${r.recordedAt}-${String(i)}`} className="flex flex-col border-t pt-2">
                <span className="text-2xs text-muted-foreground">
                  {shortTime(r.recordedAt)} · {REV_SOURCE[r.source] ?? r.source}
                </span>
                <span className="wrap-anywhere whitespace-pre-wrap">{r.body ?? ""}</span>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

function Who({ text }: { text: string }) {
  return text === "" ? null : <OneLine text={text} className="max-w-full text-2xs text-muted-foreground" />;
}

/** Tin shop gửi: chữ, tệp, nút trả lời nhanh đã gửi, trạng thái gửi. */
function OutBody({ m, ctx }: { m: ChatMessage; ctx: BubbleContext }) {
  const ext = m.origin === "page_external" || m.origin === "own_echo_unmatched";
  return (
    <>
      {m.body !== undefined && m.body !== "" && (
        <Body
          text={m.body}
          look={m.origin === "automation" ? "auto" : ext ? "ext" : "out"}
          {...(m.origin === "automation" ? { tag: "Tin tự động" } : {})}
        />
      )}
      <Attachments conversationId={ctx.conversationId} items={m.attachments} outgoing />
      {(m.quickReplies?.length ?? 0) > 0 && (
        <div className="flex flex-wrap justify-end gap-1">
          {m.quickReplies?.map((q) => (
            <Badge key={q.payload} variant="outline" className="max-w-48">
              <OneLine text={q.title} />
            </Badge>
          ))}
        </div>
      )}
      {ext ? (
        <Meta>
          {hhmm(m.sentAt)}
          {ctx.channel !== "zalo" && <span>· không biết người gửi</span>}
        </Meta>
      ) : (
        <SendStatus m={m} canReply={ctx.canReply} onChanged={ctx.onChanged} />
      )}
    </>
  );
}

const COL = "flex max-w-4/5 min-w-0 flex-col gap-1";

function Bubble({
  m,
  replies,
  ctx,
  cont,
}: {
  m: ChatMessage;
  replies: readonly ChatMessage[];
  ctx: BubbleContext;
  cont: boolean;
}) {
  if (m.kind === "system")
    return <p className="self-center text-center text-xs text-muted-foreground">{m.body ?? ""}</p>;
  if (m.origin === "history") {
    const out = m.direction === "out";
    return (
      <div className={cn(COL, out ? "items-end self-end" : "self-start", "opacity-80")}>
        <Who text={`${out ? "Page" : "Khách"} · ${dayMonth(m.sentAt)} · trước khi kết nối CRM`} />
        {m.body !== undefined && <Body text={m.body} look="hist" />}
        <Attachments conversationId={ctx.conversationId} items={m.attachments} outgoing={out} />
      </div>
    );
  }
  if (m.kind === "note")
    return (
      <div className={cn(COL, "items-end self-end")}>
        <Who text={`${m.senderName ?? m.sender?.name ?? ""} · ghi chú`} />
        <Body text={m.body ?? ""} look="note" tag="Ghi chú nội bộ · Chỉ nhân viên thấy" />
        <Meta>{hhmm(m.sentAt)} · không gửi cho khách</Meta>
      </div>
    );
  if (m.direction === "out") {
    const who = m.kind === "private_reply" ? `Nhắn riêng · ${outWho(m, ctx.channel)}` : outWho(m, ctx.channel);
    return (
      <div className={cn(COL, "items-end self-end", m.sendStatus === "discarded" && "opacity-60")}>
        {!cont && <Who text={who} />}
        <OutBody m={m} ctx={ctx} />
      </div>
    );
  }
  const comment = m.kind === "comment";
  const name = m.senderName ?? "";
  return (
    <div className={cn(COL, "self-start", m.removed && "opacity-70")}>
      {comment && <Who text={name === "" ? "comment" : `${name} · comment`} />}
      {m.removed ? (
        <p className="rounded-2xl border border-dashed px-3.5 py-2 text-sm text-muted-foreground wrap-anywhere">
          Khách đã xóa comment này · {hhmm(m.sentAt)}
          {m.body !== undefined && m.body !== "" && (
            <span aria-label="Nội dung trước khi xóa"> · trước khi xóa: “{m.body}”</span>
          )}
        </p>
      ) : (
        <>
          {m.body !== undefined && m.body !== "" && <Body text={m.body} look="in" />}
          <Attachments conversationId={ctx.conversationId} items={m.attachments} outgoing={false} />
          <Meta>
            {hhmm(m.sentAt)}
            {m.isHidden && (
              <>
                <span>·</span>
                <Badge variant="outline" className="h-4 px-1 text-2xs">
                  Đã ẩn trên Page
                </Badge>
                <span>{hiddenNote(m.hiddenReason)}trên Facebook chỉ người comment và bạn bè họ thấy</span>
              </>
            )}
            {m.editedCount > 0 && (
              <>
                <span>·</span>
                <Badge variant="outline" className="h-4 px-1 text-2xs">
                  Khách đã sửa
                </Badge>
                <Revisions m={m} />
              </>
            )}
          </Meta>
          {comment && ctx.canReply && <CommentActions m={m} ctx={ctx} />}
        </>
      )}
      {replies.length > 0 && (
        <div className="mt-1 flex flex-col gap-2 border-l-2 pl-3">
          {replies.map((r) => (
            <div key={r.id} className="flex flex-col items-start gap-1">
              <Who text={`Trả lời công khai · ${outWho(r, ctx.channel)}`} />
              <OutBody m={r} ctx={ctx} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface Older {
  pages: ChatMessage[][];
  cursor: string | undefined;
  loading: boolean;
  error: unknown;
}

/** Cách đáy bao nhiêu px thì coi là "đang ở tin mới nhất". */
const STICK_PX = 80;

export function MessageList({ ctx, unreadCount }: { ctx: BubbleContext; unreadCount: number }) {
  const id = ctx.conversationId;
  const latest = useQuery(latestMessagesQuery(id));
  const [older, setOlder] = useState<Older>({ pages: [], cursor: undefined, loading: false, error: null });
  const cursor = older.pages.length > 0 ? older.cursor : latest.data?.olderCursor;
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const keepFrom = useRef<number | null>(null);

  const loadOlder = async () => {
    if (cursor === undefined || older.loading) return;
    keepFrom.current = box.current?.scrollHeight ?? null;
    setOlder((o) => ({ ...o, loading: true, error: null }));
    try {
      const p = await unwrap(listMessages({ path: { id }, query: { before: cursor, limit: MESSAGE_PAGE } }));
      setOlder((o) => ({ pages: [p.items, ...o.pages], cursor: p.olderCursor, loading: false, error: null }));
    } catch (e) {
      setOlder((o) => ({ ...o, loading: false, error: e }));
    }
  };

  const all = mergeMessages([...older.pages, latest.data?.items ?? []]);
  const tailId = all.at(-1)?.id;
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return;
    if (keepFrom.current !== null) {
      el.scrollTop += el.scrollHeight - keepFrom.current;
      keepFrom.current = null;
    } else if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [tailId, all.length]);

  const read = useWriteAction((key, b: { id: string; upTo: string }) =>
    unwrap(markConversationRead({ path: { id: b.id }, body: { upToMessageId: b.upTo }, headers: idem(key) })),
  );
  const marked = useRef<string | null>(null);
  const upTo = lastInbound(latest.data?.items ?? [])?.id;
  useEffect(() => {
    if (unreadCount === 0 || upTo === undefined || marked.current === upTo) return;
    marked.current = upTo;
    void read.run({ id, upTo });
  }, [unreadCount, upTo, id, read]);

  const ids = new Set(all.map((m) => m.id));
  const nested = (m: ChatMessage) =>
    m.direction === "out" && m.kind === "comment" && m.parentMessageId !== undefined && ids.has(m.parentMessageId);
  const repliesOf = (m: ChatMessage) => all.filter((r) => nested(r) && r.parentMessageId === m.id);
  const placed = placeMessages(
    all.filter((m) => !nested(m)),
    ctx.nowMs,
  );
  return (
    <div
      ref={box}
      role="log"
      aria-label="Tin của hội thoại"
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 md:px-6"
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
      }}
    >
      {cursor !== undefined && (
        <Button
          variant="outline"
          size="sm"
          className="self-center"
          disabled={older.loading}
          onClick={() => void loadOlder()}
        >
          {older.loading ? "Đang tải tin cũ…" : "Xem tin cũ hơn"}
        </Button>
      )}
      {older.error !== null && (
        <p className="self-center text-xs text-destructive" role="alert">
          {errorMessage(older.error)}
        </p>
      )}
      {latest.isPending && <LoadingLines rows={4} />}
      {latest.isError && (
        <p className="self-center text-sm text-destructive" role="alert">
          {errorMessage(latest.error)}
        </p>
      )}
      {latest.isSuccess && all.length === 0 && (
        <p className="m-auto text-sm text-muted-foreground">Chưa có tin nào trong hội thoại này.</p>
      )}
      {placed.map(({ m, day, cont }) => (
        <Fragment key={m.id}>
          {day !== null && (
            <span className="self-center rounded-full bg-muted px-3 py-0.5 text-xs text-muted-foreground">{day}</span>
          )}
          <Bubble m={m} replies={repliesOf(m)} ctx={ctx} cont={cont} />
        </Fragment>
      ))}
    </div>
  );
}
