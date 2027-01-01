// Một tin trong khung chat: tin của khách, của shop, ghi chú nội bộ, tin hệ thống; ảnh, video; trạng thái gửi và hai nút
// Bỏ, Gửi lại. OutgoingBubble là tin vừa bấm Gửi mà máy chủ chưa nhận.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { memo, useState, type ReactNode } from "react";
import { Clock, ExternalLink, FileText, ImageOff, RotateCw, TriangleAlert } from "lucide-react";
import { discardMessage, getAttachmentUrl, resendMessage, type ChatAttachment, type ChatMessage } from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Marker, MarkerContent } from "@/components/ui/marker";
import { Message, MessageContent, MessageFooter, MessageHeader } from "@/components/ui/message";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { Popup, PopupBody, PopupFooter, failToast } from "../../../shared/khung";
import { canResend, canRetry } from "./composerRules";
import {
  commentNotice,
  isLong,
  playableVideoUrl,
  statusView,
  thousands,
  type PlacedMessage,
} from "./conversationRules";
import { drafts, type Outgoing } from "./drafts";
import { idem, putMessages, refreshConversation } from "./messageWrites";
import { VN_TIME_ZONE } from "../../../app/time";

const HM = new Intl.DateTimeFormat("en-GB", {
  timeZone: VN_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const NOTE = "*:data-[slot=bubble-content]:border-st-amber-line *:data-[slot=bubble-content]:bg-st-amber-bg";
const BROKEN = "*:data-[slot=bubble-content]:border-destructive";

function senderOf(m: ChatMessage): string | null {
  if (m.direction === "in") return null;
  if (m.origin === "automation") return "Tin tự động";
  const name = m.senderName ?? m.sender?.name;
  if (m.origin === "staff") return name ?? "Nhân viên";
  return name ?? "Gửi ngoài CRM";
}

export const MessageBubble = memo(function MessageBubble({
  placed: { m, day, cont, last },
  channel,
  pancake,
  canReply,
  start = false,
}: {
  placed: PlacedMessage;
  /** Tên nền tảng trong câu báo lỗi. */
  channel: string;
  /** Địa chỉ trang trên Pancake, để xem ảnh đã hết hạn. */
  pancake: string;
  canReply: boolean;
  /** Trả lời nằm dưới bình luận: cả tin của shop cũng canh trái. */
  start?: boolean;
}) {
  const out = m.direction === "out";
  const note = m.kind === "note";
  const sender = senderOf(m);
  const status = out && !note ? statusView(m) : null;
  const body = m.body ?? "";
  const notice = commentNotice(m);
  const side = out && !start ? "end" : "start";
  return (
    <div className={cont ? "pt-1" : "pt-4"}>
      {day !== null && (
        <Marker variant="separator" className="pb-4 text-xs text-foreground-mid">
          <MarkerContent>{day}</MarkerContent>
        </Marker>
      )}
      {m.kind === "system" ? (
        <p className="text-center text-xs text-foreground-mid">{body}</p>
      ) : notice !== null ? (
        <p className="text-center text-xs text-foreground-mid">
          Nhắn riêng từ bình luận ·{" "}
          <Button variant="link" size="sm" className="h-auto p-0 text-xs text-primary-strong max-md:h-11" asChild>
            <a href={notice} target="_blank" rel="noreferrer">
              Xem bình luận
            </a>
          </Button>
        </p>
      ) : (
        <Message align={side}>
          <MessageContent className="gap-1">
            {!cont && sender !== null && (
              <MessageHeader className="font-normal text-foreground-mid">
                {note ? `${sender} ghi chú · Chỉ nhân viên thấy` : sender}
              </MessageHeader>
            )}
            {m.attachments.length > 0 && <Attachments m={m} pancake={pancake} end={side === "end"} />}
            {body !== "" && (
              <Bubble
                align={side}
                variant={out ? "tinted" : "outline"}
                className={cn(
                  "max-w-[min(85%,36rem)]",
                  note && NOTE,
                  status?.kind === "fix" && BROKEN,
                  m.sendStatus === "discarded" && "opacity-60",
                )}
              >
                <BubbleContent className="whitespace-pre-wrap">
                  <LongText text={body} />
                </BubbleContent>
              </Bubble>
            )}
            {m.removed && (
              <MessageFooter className="font-normal text-foreground-mid">
                {out ? "Tin đã xóa" : "Khách đã xóa"}
              </MessageFooter>
            )}
            {status?.kind === "fix" ? (
              <Fix
                title={status.title}
                text={(status.warn ?? status.text).replaceAll("Facebook", channel)}
                start={start}
              >
                {canReply && <FixButtons m={m} />}
              </Fix>
            ) : (
              last && (
                <MessageFooter className="font-normal text-foreground-mid tabular-nums">
                  {[HM.format(Date.parse(m.sentAt)), status?.text, status?.note?.replaceAll("Facebook", channel)]
                    .filter((t) => t !== undefined)
                    .join(" · ")}
                </MessageFooter>
              )
            )}
          </MessageContent>
        </Message>
      )}
    </div>
  );
});

function LongText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (!isLong(text) || open) return text;
  return (
    <>
      <span className="line-clamp-8">{text}</span>
      <Button
        variant="link"
        size="sm"
        className="h-auto p-0 pt-1 text-primary-strong max-md:h-11"
        onClick={() => {
          setOpen(true);
        }}
      >
        Xem hết ({thousands(text.length)} ký tự)
      </Button>
    </>
  );
}

/** Tin chưa gửi được: lý do và nút, đứng ngay dưới tin. */
function Fix({
  title,
  text,
  start = false,
  children,
}: {
  title: string;
  text: string;
  start?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex max-w-[min(85%,36rem)] flex-col gap-1.5 pb-2",
        start ? "items-start self-start" : "items-end self-end text-right",
      )}
    >
      <p className="text-xs text-destructive">
        <span className="font-semibold">{title}</span> {text}
      </p>
      <div className="flex gap-2">{children}</div>
    </div>
  );
}

function FixButtons({ m }: { m: ChatMessage }) {
  const qc = useQueryClient();
  const [ask, setAsk] = useState(false);
  const resend = useWriteAction((key, b: { id: string }) =>
    unwrap(resendMessage({ path: { id: b.id }, headers: idem(key) })),
  );
  const discard = useWriteAction((key, b: { id: string }) =>
    unwrap(discardMessage({ path: { id: b.id }, headers: idem(key) })),
  );
  const busy = resend.pending || discard.pending;
  const how = canResend(m);

  const doResend = async () => {
    const r = await resend.run({ id: m.id });
    setAsk(false);
    if (r.ok) putMessages(qc, m.conversationId, [{ ...m, sendStatus: "discarded" }, r.data.message]);
    else failToast("Chưa gửi lại được", r.error);
    refreshConversation(qc, m.conversationId);
  };
  const doDiscard = async () => {
    const r = await discard.run({ id: m.id });
    if (r.ok) putMessages(qc, m.conversationId, [r.data]);
    else failToast("Chưa bỏ được tin", r.error);
    refreshConversation(qc, m.conversationId);
  };
  return (
    <>
      <Button variant="outline" size="sm" className="max-md:h-11" disabled={busy} onClick={() => void doDiscard()}>
        {discard.pending && <Spinner />} Bỏ
      </Button>
      {how !== "no" && (
        <Button
          variant="outline"
          size="sm"
          className="max-md:h-11"
          disabled={busy}
          onClick={() => {
            if (how === "ask") setAsk(true);
            else void doResend();
          }}
        >
          {resend.pending ? <Spinner /> : <RotateCw />} Gửi lại
        </Button>
      )}
      {ask && (
        <AskTwice
          text={m.body ?? "Ảnh, video"}
          busy={busy}
          onClose={() => {
            setAsk(false);
          }}
          onSend={() => void doResend()}
        />
      )}
    </>
  );
}

function AskTwice({
  text,
  busy,
  onClose,
  onSend,
}: {
  text: string;
  busy: boolean;
  onClose: () => void;
  onSend: () => void;
}) {
  return (
    <Popup
      icon={TriangleAlert}
      tone="warning"
      title="Gửi lại tin này?"
      text="Khách có thể nhận tin này hai lần"
      busy={busy}
      onClose={onClose}
    >
      <PopupBody className="gap-3">
        <p className="line-clamp-6 rounded-lg bg-muted px-3 py-2 whitespace-pre-wrap">{text}</p>
        <p className="text-foreground-mid">
          CRM không biết tin đã tới khách chưa. Xem trên Pancake trước thì chắc hơn.
        </p>
      </PopupBody>
      <PopupFooter confirm="Gửi lại" icon={RotateCw} busy={busy} onCancel={onClose} onConfirm={onSend} />
    </Popup>
  );
}

const WAIT_TEXT = { queued: "Đang gửi…", sending: "Đang gửi…", waiting: "Chờ tệp gửi xong…" } as const;

export function OutgoingBubble({ o, start = false }: { o: Outgoing; start?: boolean }) {
  const [ask, setAsk] = useState(false);
  const stuck = o.phase === "unknown" || o.phase === "failed";
  const send = () => {
    setAsk(false);
    drafts.retry(o.key, crypto.randomUUID());
  };
  if (o.phase === "waiting" && o.text === "") return null;
  return (
    <div className="pt-4">
      <Message align={start ? "start" : "end"}>
        <MessageContent className="gap-1">
          {o.box === "private" && (
            <MessageHeader className="font-normal text-foreground-mid">Tin riêng, chỉ khách thấy</MessageHeader>
          )}
          {/* waiting: ảnh đã là tin của máy chủ ở ngay trên, ở đây chỉ còn chữ đang chờ. */}
          {o.media !== undefined &&
            o.phase !== "waiting" &&
            (o.media.kind === "image" ? (
              <img
                src={o.media.url}
                alt={o.media.name}
                className={cn(
                  "size-56 max-w-full self-end rounded-xl border object-cover",
                  stuck && "border-destructive",
                )}
              />
            ) : (
              <video
                src={o.media.url}
                className={cn(
                  "aspect-video w-64 max-w-full self-end rounded-xl border bg-foreground",
                  stuck && "border-destructive",
                )}
              />
            ))}
          {o.image !== undefined && o.phase !== "waiting" && (
            <img
              src={o.image.url}
              alt="Ảnh của mẫu"
              className={cn(
                "size-56 max-w-full self-end rounded-xl border object-cover",
                stuck && "border-destructive",
              )}
            />
          )}
          {o.text !== "" && (
            <Bubble
              align={start ? "start" : "end"}
              variant="tinted"
              className={cn("max-w-[min(85%,36rem)]", o.box === "note" && NOTE, stuck && BROKEN)}
            >
              <BubbleContent className="whitespace-pre-wrap">
                <LongText text={o.text} />
              </BubbleContent>
            </Bubble>
          )}
          {o.phase === "unknown" || o.phase === "failed" ? (
            <Fix
              title={o.phase === "unknown" ? "Mất mạng, chưa rõ đã gửi chưa." : "Chưa gửi được."}
              text={o.phase === "unknown" ? "Bấm Gửi lại, khách không nhận hai lần." : (o.why ?? "")}
              start={start}
            >
              <Button
                variant="outline"
                size="sm"
                className="max-md:h-11"
                onClick={() => {
                  drafts.done(o.key);
                }}
              >
                Bỏ
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="max-md:h-11"
                onClick={() => {
                  if (canRetry(o, Date.now()) === "ask") setAsk(true);
                  else send();
                }}
              >
                <RotateCw /> Gửi lại
              </Button>
            </Fix>
          ) : (
            <MessageFooter role="status" className="font-normal">
              {WAIT_TEXT[o.phase]}
            </MessageFooter>
          )}
        </MessageContent>
      </Message>
      {ask && (
        <AskTwice
          text={o.text}
          busy={false}
          onClose={() => {
            setAsk(false);
          }}
          onSend={send}
        />
      )}
    </div>
  );
}

const isImage = (a: ChatAttachment) => a.type === "image" || a.type === "sticker";

function Attachments({ m, pancake, end }: { m: ChatMessage; pancake: string; end: boolean }) {
  const [big, setBig] = useState<string | null>(null);
  const [gone, setGone] = useState(0);
  const images = m.attachments.filter(isImage);
  const rest = m.attachments.filter((a) => !isImage(a));
  const lose = () => {
    setGone((n) => n + 1);
  };
  return (
    <div className={cn("flex max-w-full flex-col gap-1", end && "self-end")}>
      {images.length > 0 && (
        <div className={cn("grid gap-1", images.length === 1 ? "w-56 max-w-full" : "w-72 max-w-full grid-cols-3")}>
          {images.map((a, i) => (
            <WithUrl key={i} conversationId={m.conversationId} a={a} box="aspect-square w-full" onGone={lose}>
              {(url, fail) => (
                <Button
                  variant="ghost"
                  aria-label="Xem ảnh to"
                  className="aspect-square h-auto w-full overflow-hidden rounded-xl border-border p-0"
                  onClick={() => {
                    setBig(url);
                  }}
                >
                  <img src={url} alt="" loading="lazy" onError={fail} className="size-full object-cover" />
                </Button>
              )}
            </WithUrl>
          ))}
        </div>
      )}
      {rest.map((a, i) => (
        <WithUrl
          key={i}
          conversationId={m.conversationId}
          a={a}
          box={a.type === "video" ? "aspect-video w-64" : "h-12 w-64"}
          onGone={lose}
        >
          {(url, fail) =>
            a.type === "video" ? (
              <video
                src={playableVideoUrl(url)}
                controls
                preload="metadata"
                onError={fail}
                className="aspect-video w-64 max-w-full rounded-xl border bg-foreground"
              />
            ) : a.type === "audio" ? (
              <audio src={url} controls preload="none" onError={fail} className="h-12 w-64 max-w-full" />
            ) : (
              <Button
                asChild
                variant="outline"
                className="h-auto max-w-[min(100%,16rem)] justify-start py-2 text-primary-strong max-md:min-h-11"
              >
                <a href={url} target="_blank" rel="noreferrer">
                  {a.type === "fallback" ? <ExternalLink /> : <FileText />}{" "}
                  <span className="truncate">{a.name ?? (a.type === "fallback" ? "Mở liên kết" : "Mở tệp")}</span>
                </a>
              </Button>
            )
          }
        </WithUrl>
      ))}
      {gone > 0 && (
        <Button asChild variant="link" size="sm" className="h-auto self-start p-0 text-primary-strong max-md:h-11">
          <a href={pancake} target="_blank" rel="noreferrer">
            <ExternalLink /> Mở trên Pancake
          </a>
        </Button>
      )}
      {big !== null && (
        <Dialog
          open
          onOpenChange={() => {
            setBig(null);
          }}
        >
          <DialogContent aria-describedby={undefined} className="w-max p-2 sm:max-w-[calc(100%-2rem)]">
            <DialogTitle className="sr-only">Ảnh khách gửi</DialogTitle>
            <img src={big} alt="" className="max-h-[85dvh] max-w-[calc(100vw-3rem)] rounded-lg object-contain" />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

/** Địa chỉ của tệp: link của kênh, hay xin máy chủ với tệp nằm trong kho; hết hạn thì ô xám cùng cỡ. */
function WithUrl({
  conversationId,
  a,
  box,
  onGone,
  children,
}: {
  conversationId: string;
  a: ChatAttachment;
  box: string;
  onGone: () => void;
  children: (url: string, fail: () => void) => ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  const { fileId = "" } = a;
  const stored = useQuery({
    queryKey: queryKey("conversation.attachment", conversationId, fileId),
    queryFn: () => unwrap(getAttachmentUrl({ path: { id: conversationId, fileId } })),
    enabled: a.url === undefined && fileId !== "",
    staleTime: 4 * 60_000,
  });
  const url = a.url ?? stored.data?.url;
  if (url !== undefined && !failed) {
    return children(url, () => {
      setFailed(true);
      onGone();
    });
  }
  if (!failed && stored.isLoading) return <Skeleton className={cn("rounded-xl", box)} />;
  const what = isImage(a) ? "Ảnh" : a.type === "video" ? "Video" : "Tệp";
  // Tệp vừa gửi: kênh giữ, link xem lại về cùng lần đọc tin sau.
  const waiting = a.status === "pending" && !failed;
  return (
    <div
      className={cn(
        "flex max-w-full flex-col items-center justify-center gap-1 rounded-xl bg-muted p-2 text-center text-xs text-foreground-mid",
        box,
      )}
    >
      {waiting ? <Clock aria-hidden className="size-4" /> : <ImageOff aria-hidden className="size-4" />}
      {waiting ? `${what} chưa có bản xem lại` : `${what} đã hết hạn`}
    </div>
  );
}
