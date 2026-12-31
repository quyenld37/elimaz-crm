// Ô soạn dính đáy khung chat: Trả lời và Ghi chú nội bộ (hai bản nháp riêng), thời gian còn lại, nút Nhãn, nút Gửi.
// Hội thoại bình luận: phải chọn bình luận trước; trả lời công khai và nhắn riêng là hai bản nháp, đổi nhãn rõ.
// Bấm Gửi là chữ và ảnh rời ô soạn vào hàng chờ của đúng hội thoại này (drafts.ts), Outbox đưa đi.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Globe, ImagePlus, Lock, MessageCircleMore, SendHorizontal, StickyNote, Tag, X } from "lucide-react";
import type { ChatMessage, ConversationDetail } from "../../../api";
import { useNow } from "../../../app/useNow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMessageScroller } from "@/components/ui/message-scroller";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { LockedItems, LockedMenu, failToast } from "../../../shared/khung";
import { subscribeMedia } from "../../../shared/media";
import { accountsQuery } from "../accounts";
import { TagMenu, useTagToggle } from "../TagMenu";
import { commentSendLock, targetProblem } from "./commentRules";
import { keyAction, sendState, textProblem } from "./composerRules";
import { drafts, type Box, type ReplyMode } from "./drafts";
import { latestMessagesQuery } from "./messageWrites";
import { IMAGE_TYPES, VIDEO_TYPES, fileProblem, shrinkImage } from "./shrinkImage";
import { useTemplatePicker } from "./TemplatePicker";
import { usePresenceHeartbeat } from "./usePresenceHeartbeat";

const TOUCH = "(pointer: coarse)";
const onTouch = subscribeMedia(TOUCH);
const isTouch = () => typeof window.matchMedia === "function" && window.matchMedia(TOUCH).matches;

/** Ngừng gõ chừng này thì thôi báo đồng nghiệp "đang trả lời". */
const TYPING_MS = 20_000;
const LATER = ["Gửi nhãn dán", "Gửi nhiều ảnh một lượt", "Thả cảm xúc", "Gửi nhiều khách một lúc"];

export function Composer({
  detail,
  channel,
  canReply,
}: {
  detail: ConversationDetail;
  channel: string;
  canReply: boolean;
}) {
  const id = detail.conversation.id;
  const comment = detail.conversation.kind === "comment";
  const [tab, setTab] = useState<"reply" | "note">("reply");
  const target = useSyncExternalStore(drafts.subscribe, () => drafts.target(id));
  // Bấm "Trả lời công khai" hay "Nhắn riêng" ở một bình luận thì về tab trả lời.
  const [seen, setSeen] = useState(target);
  if (seen !== target) {
    setSeen(target);
    if (target !== undefined) setTab("reply");
  }
  const mode: ReplyMode = target?.mode ?? "public";
  const box: Box = tab === "note" ? "note" : comment && mode === "private" ? "private" : "reply";
  const kind = comment && box === "reply" ? "comment" : box;
  const picked = useQuery({ ...latestMessagesQuery(id), enabled: comment }).data?.items.find(
    (m) => m.id === target?.commentId,
  );
  const text = useSyncExternalStore(drafts.subscribe, () => drafts.text(id, box));
  const file = useSyncExternalStore(drafts.subscribe, () => drafts.file(id));
  const pictures = useSyncExternalStore(drafts.subscribe, () => drafts.images(id));
  const touch = useSyncExternalStore(onTouch, isTouch, () => false);
  const [shrinking, setShrinking] = useState(false);
  // Máy chủ bật, tắt việc nhận tệp theo kênh (PANCAKE_MEDIA_ENABLED); chưa biết thì để khóa.
  const accounts = useQuery(accountsQuery).data?.items;
  const account = accounts?.find((a) => a.id === detail.page.id);
  const canMedia = account?.features?.mediaUpload === true;
  // Zalo không cho OA gửi video trong tin nhắn (tài liệu Zalo, gửi thử bị từ chối 30/12/2026).
  const canVideo = account?.platform !== "zalo";
  const field = useRef<HTMLTextAreaElement>(null);
  const { scrollToEnd } = useMessageScroller();
  const typing = useTyping(id);
  const now = useNow();

  useEffect(() => {
    if (target !== undefined && !touch) field.current?.focus();
  }, [target, touch]);

  const stateAt = (ms: number) => sendState(detail.sendPolicy, detail.page.sendMode, ms, { canReply, channel });
  const state = stateAt(now);
  // Bình luận không có hạn 24 giờ như hộp thư, chỉ khóa khi chỉ xem hay thiếu quyền.
  const lock = comment ? commentSendLock(canReply, detail.page.sendMode) : state.locked ? state.text : null;
  const blocked = comment && box !== "note" && target !== undefined ? targetProblem(picked, mode, now) : null;
  const unaimed = comment && box !== "note" && target === undefined;
  const problem = textProblem(text.trim(), kind);
  const attached = !comment && box === "reply" ? file : undefined;
  const templateImages = !comment && box === "reply" ? pictures : [];
  const empty = text.trim() === "" && attached === undefined && templateImages.length === 0;
  const filling = useSyncExternalStore(drafts.subscribe, () => drafts.filling(id, box));
  const privateText = useSyncExternalStore(drafts.subscribe, () => drafts.isPrivate(id, box));
  const templates = useTemplatePicker({
    conversationId: id,
    pageId: detail.page.id,
    box,
    enabled: canReply && box !== "note" && lock === null,
    withImages: !comment && box === "reply",
    text,
    field,
    touch,
  });

  const send = () => {
    // Đọc lại từ kho, không dùng chữ của lần vẽ trước: bấm nút lúc bộ gõ vừa chốt chữ vẫn lấy đủ.
    const body = drafts.text(id, box).trim();
    const hasFile = !comment && box === "reply" && (drafts.file(id) !== undefined || drafts.images(id).length > 0);
    // Đang chờ điền mẫu: trong ô còn chữ "/…", chưa được gửi.
    if (shrinking || drafts.filling(id, box) || (body === "" && !hasFile) || textProblem(body, kind) !== null) return;
    let commentId: string | undefined;
    if (box !== "note") {
      if (lock !== null || (!comment && stateAt(Date.now()).locked)) return;
      if (comment) {
        // Đọc lại đích: vừa bấm "x" hay đổi bình luận thì không gửi theo đích cũ.
        const aim = drafts.target(id);
        if (aim?.mode !== mode || targetProblem(picked, mode, Date.now()) !== null) return;
        commentId = aim.commentId;
      }
    }
    drafts.queue(id, box, body, crypto.randomUUID(), commentId);
    typing.stop();
    // Trả lời bình luận hiện ngay dưới bình luận đó, không kéo xuống cuối.
    if (commentId === undefined) scrollToEnd();
    if (!touch) field.current?.focus();
  };

  const pick = async (f: File) => {
    const bad = fileProblem(f, canVideo);
    if (bad !== null) {
      failToast("Chưa chọn được tệp", bad);
      return;
    }
    const kind = IMAGE_TYPES.includes(f.type) ? "image" : "video";
    setShrinking(true);
    try {
      const blob = kind === "image" ? await shrinkImage(f) : f;
      // `id` là hội thoại lúc chọn: đổi hội thoại trong lúc thu nhỏ thì ảnh vẫn về đúng chỗ.
      drafts.setFile(id, { kind, name: f.name, blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      failToast("Chưa chọn được ảnh", e instanceof Error ? e.message : e);
    } finally {
      setShrinking(false);
    }
  };

  if (!canReply) {
    return (
      <footer className="border-t bg-background p-3">
        <LockLine text={state.locked ? state.text : ""} />
      </footer>
    );
  }
  const closed = box !== "note" && lock !== null;
  return (
    <footer className="@container flex flex-col gap-2 border-t bg-background p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {/* Khung quá hẹp (máy tính bảng, menu trái còn mở): hai tab xếp chồng để không bị cắt chữ. */}
        <Tabs
          className="@max-2xs:w-full"
          value={tab}
          onValueChange={(v) => {
            setTab(v === "note" ? "note" : "reply");
          }}
        >
          <TabsList className="max-md:h-11! @max-2xs:h-auto! @max-2xs:w-full @max-2xs:flex-col">
            <TabsTrigger value="reply" className="px-3 @max-2xs:w-full">
              {!comment ? "Trả lời" : mode === "private" ? "Nhắn riêng" : "Trả lời công khai"}
            </TabsTrigger>
            <TabsTrigger value="note" className="px-3 @max-2xs:w-full">
              Ghi chú nội bộ
            </TabsTrigger>
          </TabsList>
        </Tabs>
        {box === "reply" && !comment && !state.locked && state.left !== null && (
          <span
            className={cn(
              "text-xs tabular-nums",
              state.warn ? "font-semibold text-st-amber-fg" : "text-muted-foreground",
            )}
          >
            {state.left}
          </span>
        )}
      </div>
      {closed && <LockLine text={lock} />}
      {!closed && comment && box !== "note" && (target !== undefined || text !== "") && (
        <Aim
          mode={mode}
          name={detail.conversation.customer.name}
          chosen={target !== undefined}
          picked={picked}
          problem={blocked}
          onDrop={() => {
            drafts.setTarget(id, undefined);
          }}
        />
      )}
      {attached !== undefined && (
        <div className="flex items-center gap-3 rounded-lg border p-2">
          {attached.kind === "image" ? (
            <img src={attached.url} alt="" className="size-14 rounded-lg object-cover" />
          ) : (
            <video src={attached.url} className="h-14 w-24 rounded-lg bg-foreground" />
          )}
          <span className="min-w-0 flex-1 truncate text-sm">{attached.name}</span>
          <Button
            variant="ghost"
            size="icon-lg"
            className="max-md:size-11"
            aria-label="Bỏ tệp này"
            onClick={() => {
              drafts.setFile(id, undefined);
            }}
          >
            <X />
          </Button>
        </div>
      )}
      {templateImages.length > 0 && (
        <ul aria-label="Ảnh của mẫu" className="flex flex-wrap gap-2">
          {templateImages.map((image, i) => (
            <li key={image.fileId} className="relative">
              <img src={image.url} alt={`Ảnh ${String(i + 1)} của mẫu`} className="size-14 rounded-lg object-cover" />
              <Button
                variant="outline"
                size="icon-xs"
                className="absolute -top-1.5 -right-1.5 rounded-full max-md:size-8"
                aria-label={`Bỏ ảnh ${String(i + 1)} của mẫu`}
                onClick={() => {
                  drafts.setImages(
                    id,
                    templateImages.filter((x) => x !== image),
                  );
                }}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {/* Ô trả lời khóa mà còn chữ dở: chữ vẫn hiện để chép. */}
      {(!closed || text !== "") && (
        <div className="relative">
          {templates.list}
          <Textarea
            {...templates.fieldProps}
            ref={field}
            aria-label={FIELD[kind]}
            aria-invalid={problem !== null}
            placeholder={
              box === "note"
                ? "Ghi chú cho nhân viên, khách không thấy"
                : unaimed
                  ? PICK_FIRST
                  : `Nhập ${FIELD[kind].toLocaleLowerCase("vi-VN")}${touch ? "" : ", Enter để gửi"}`
            }
            readOnly={closed}
            className={cn("max-h-40 resize-none", box === "note" && "border-st-amber-line bg-st-amber-bg")}
            value={text}
            onChange={(e) => {
              templates.onCaret(e.target);
              drafts.setText(id, box, e.target.value);
              if (box !== "note") typing.touch(e.target.value !== "");
            }}
            onSelect={(e) => {
              templates.onCaret(e.currentTarget);
            }}
            onFocus={(e) => {
              templates.onCaret(e.currentTarget);
            }}
            onBlur={templates.onBlur}
            onKeyDown={(e) => {
              if (templates.onKeyDown(e)) return;
              // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari chỉ báo Enter của bộ gõ bằng keyCode 229.
              const { isComposing, keyCode } = e.nativeEvent;
              if (keyAction({ key: e.key, shiftKey: e.shiftKey, isComposing, keyCode }, touch) !== "send") return;
              e.preventDefault();
              send();
            }}
          />
        </div>
      )}
      {filling && (
        <p role="status" className="flex items-center gap-2 text-xs text-foreground-mid">
          <Spinner /> Đang điền mẫu
        </p>
      )}
      {!closed && comment && box === "reply" && privateText && (
        <p role="status" className="rounded-lg bg-st-amber-bg px-3 py-1.5 text-xs font-semibold text-st-amber-fg">
          Câu này sẽ hiện công khai, có mã đơn hoặc mã vận đơn của khách.
        </p>
      )}
      {problem !== null && (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {box !== "note" && (
          <>
            {canMedia && !closed && !comment ? (
              <PickMedia video={canVideo} busy={shrinking} onPick={(f) => void pick(f)} />
            ) : (
              <LockedItems items={["Ảnh/Video"]} />
            )}
            {closed ? <LockedItems items={["Mẫu"]} /> : templates.button}
          </>
        )}
        <TagButton detail={detail} />
        {box !== "note" && <LockedMenu items={LATER} label="Thêm" triggerClassName="max-md:h-11" />}
        {!closed && (
          <Button
            className="ml-auto h-9 px-4 max-md:h-11"
            disabled={empty || problem !== null || shrinking || filling || unaimed || blocked !== null}
            onClick={send}
          >
            {box === "note" ? <StickyNote /> : <SendHorizontal />}{" "}
            {box === "note" ? "Lưu ghi chú" : !comment ? "Gửi" : mode === "private" ? "Gửi tin riêng" : "Gửi công khai"}
          </Button>
        )}
      </div>
    </footer>
  );
}

const PICK_FIRST = "Bấm “Trả lời công khai” hay “Nhắn riêng” dưới một bình luận";

const FIELD = {
  reply: "Tin trả lời",
  comment: "Trả lời công khai",
  private: "Tin nhắn riêng",
  note: "Ghi chú nội bộ",
} as const;

/** Đang trả lời ra đâu, cho bình luận nào. Chưa chọn bình luận thì chỉ cách chọn. */
function Aim({
  mode,
  name,
  chosen,
  picked,
  problem,
  onDrop,
}: {
  mode: ReplyMode;
  name: string;
  chosen: boolean;
  picked: ChatMessage | undefined;
  problem: string | null;
  onDrop: () => void;
}) {
  if (!chosen) {
    return (
      <p role="status" className="rounded-lg bg-muted px-3 py-2.5 text-sm text-foreground-mid">
        {PICK_FIRST} rồi mới gửi được.
      </p>
    );
  }
  const secret = mode === "private";
  const Icon = secret ? MessageCircleMore : Globe;
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-lg border py-1 pr-1 pl-3",
        secret ? "border-st-violet-line bg-st-violet-bg text-st-violet-fg" : "border-input bg-muted",
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <div role="status" className="min-w-0 flex-1">
        <p className="truncate text-sm">
          <span className="font-semibold">{secret ? "Nhắn riêng cho:" : "Trả lời công khai cho:"}</span> {name}
        </p>
        <p className={cn("truncate text-xs", problem !== null && "font-semibold text-destructive")}>
          {problem ?? (picked?.body === undefined ? "Bình luận chỉ có ảnh" : `“${picked.body}”`)}
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon-lg"
        aria-label={secret ? "Bỏ nhắn riêng" : "Bỏ trả lời công khai"}
        className="max-md:size-11"
        onClick={onDrop}
      >
        <X />
      </Button>
    </div>
  );
}

/** Báo đồng nghiệp "đang xem", hay "đang trả lời" khi vừa gõ. */
function useTyping(id: string) {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  usePresenceHeartbeat(id, on ? "typing" : "viewing");
  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );
  const touch = (hasText: boolean) => {
    clearTimeout(timer.current);
    setOn(hasText);
    if (hasText)
      timer.current = setTimeout(() => {
        setOn(false);
      }, TYPING_MS);
  };
  return {
    touch,
    stop: () => {
      touch(false);
    },
  };
}

function LockLine({ text }: { text: string }) {
  return (
    <p role="status" className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm text-foreground-mid">
      <Lock aria-hidden className="size-4 shrink-0" /> {text}
    </p>
  );
}

function PickMedia({ busy, video, onPick }: { busy: boolean; video: boolean; onPick: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Input
        ref={input}
        type="file"
        aria-label={video ? "Chọn ảnh hoặc video" : "Chọn ảnh"}
        accept={(video ? [...IMAGE_TYPES, ...VIDEO_TYPES] : IMAGE_TYPES).join()}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          // Để chọn lại đúng tệp vừa bỏ vẫn có sự kiện.
          e.target.value = "";
          if (f !== undefined) onPick(f);
        }}
      />
      <Button
        variant="outline"
        size="sm"
        className="text-xs max-md:h-11"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy ? <Spinner /> : <ImagePlus />} {video ? "Ảnh/Video" : "Ảnh"}
      </Button>
    </>
  );
}

/** Nhãn của hội thoại, bấm mở menu gắn, gỡ. */
function TagButton({ detail }: { detail: ConversationDetail }) {
  const tags = useTagToggle(detail);
  const n = detail.conversation.tags.length;
  return (
    <TagMenu
      detail={detail}
      tags={tags}
      trigger={(busy) => (
        <Button variant="outline" size="sm" className="text-xs max-md:h-11" disabled={busy}>
          {busy ? <Spinner /> : <Tag />} {n === 0 ? "Nhãn" : `Nhãn (${String(n)})`}
        </Button>
      )}
    />
  );
}
