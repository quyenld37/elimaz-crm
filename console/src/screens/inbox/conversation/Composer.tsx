// Ô soạn dính đáy khung chat: Trả lời và Ghi chú nội bộ (hai bản nháp riêng), thanh nhãn nhanh, thời gian còn lại, nút Gửi.
// Bấm Gửi là chữ và ảnh rời ô soạn vào hàng chờ của đúng hội thoại này (drafts.ts), Outbox đưa đi.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, ImagePlus, Lock, SendHorizontal, StickyNote, X } from "lucide-react";
import { toast } from "sonner";
import { listConversationTags, type ConversationDetail, type ConversationTag } from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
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
import { MEDIA_READY } from "../pendingApi";
import { useTagWrite } from "../tagWrite";
import { keyAction, sendState, textProblem } from "./composerRules";
import { drafts, type Box } from "./drafts";
import { refreshConversation } from "./messageWrites";
import { IMAGE_TYPES, VIDEO_TYPES, fileProblem, shrinkImage } from "./shrinkImage";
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
  const [box, setBox] = useState<Box>("reply");
  const text = useSyncExternalStore(drafts.subscribe, () => drafts.text(id, box));
  const file = useSyncExternalStore(drafts.subscribe, () => drafts.file(id));
  const touch = useSyncExternalStore(onTouch, isTouch, () => false);
  const [shrinking, setShrinking] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const { scrollToEnd } = useMessageScroller();
  const typing = useTyping(id);
  const now = useNow();

  const comment = detail.conversation.kind === "comment";
  const stateAt = (ms: number) => sendState(detail.sendPolicy, detail.page.sendMode, ms, { canReply, channel });
  const state = stateAt(now);
  // Trả lời bình luận gửi bằng đường khác (việc 5): ở đây chưa gửi được gì ra ngoài.
  const lock = state.locked ? state.text : comment ? "Trả lời bình luận đang làm, sẽ mở ở đúng chỗ này" : null;
  const problem = textProblem(text.trim(), box);
  const attached = box === "reply" ? file : undefined;
  const empty = text.trim() === "" && attached === undefined;

  const send = () => {
    // Đọc lại từ kho, không dùng chữ của lần vẽ trước: bấm nút lúc bộ gõ vừa chốt chữ vẫn lấy đủ.
    const body = drafts.text(id, box).trim();
    const picked = box === "reply" && drafts.file(id) !== undefined;
    if (shrinking || (body === "" && !picked) || textProblem(body, box) !== null) return;
    if (box === "reply" && (comment || stateAt(Date.now()).locked)) return;
    drafts.queue(id, box, body, crypto.randomUUID());
    typing.stop();
    scrollToEnd();
    if (!touch) field.current?.focus();
  };

  const pick = async (f: File) => {
    const bad = fileProblem(f);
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
  const closed = box === "reply" && lock !== null;
  return (
    <footer className="@container flex flex-col gap-2 border-t bg-background p-3">
      <QuickTags detail={detail} />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Tabs
          value={box}
          onValueChange={(v) => {
            setBox(v === "note" ? "note" : "reply");
          }}
        >
          <TabsList className="max-md:h-10!">
            <TabsTrigger value="reply" className="px-3">
              Trả lời
            </TabsTrigger>
            <TabsTrigger value="note" className="px-3">
              Ghi chú nội bộ
            </TabsTrigger>
          </TabsList>
        </Tabs>
        {box === "reply" && !state.locked && !comment && state.left !== null && (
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
            aria-label="Bỏ tệp này"
            onClick={() => {
              drafts.setFile(id, undefined);
            }}
          >
            <X />
          </Button>
        </div>
      )}
      {/* Ô trả lời khóa mà còn chữ dở: chữ vẫn hiện để chép. */}
      {(!closed || text !== "") && (
        <Textarea
          ref={field}
          aria-label={box === "note" ? "Ghi chú nội bộ" : "Tin trả lời"}
          aria-invalid={problem !== null}
          placeholder={
            box === "note"
              ? "Ghi chú cho nhân viên, khách không thấy"
              : touch
                ? "Nhập tin trả lời"
                : "Nhập tin trả lời, Enter để gửi"
          }
          readOnly={closed}
          className={cn("max-h-40 resize-none", box === "note" && "border-st-amber-line bg-st-amber-bg")}
          value={text}
          onChange={(e) => {
            drafts.setText(id, box, e.target.value);
            if (box === "reply") typing.touch(e.target.value !== "");
          }}
          onKeyDown={(e) => {
            // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari chỉ báo Enter của bộ gõ bằng keyCode 229.
            const { isComposing, keyCode } = e.nativeEvent;
            if (keyAction({ key: e.key, shiftKey: e.shiftKey, isComposing, keyCode }, touch) !== "send") return;
            e.preventDefault();
            send();
          }}
        />
      )}
      {problem !== null && (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {box === "reply" && (
          <>
            {MEDIA_READY && !closed ? (
              <PickMedia busy={shrinking} onPick={(f) => void pick(f)} />
            ) : (
              <LockedItems items={["Ảnh/Video"]} />
            )}
            <LockedItems items={["Mẫu"]} />
            <LockedMenu items={LATER} label="Thêm" />
          </>
        )}
        {!closed && (
          <Button
            className="ml-auto h-9 px-4 max-md:h-11"
            disabled={empty || problem !== null || shrinking}
            onClick={send}
          >
            {box === "note" ? <StickyNote /> : <SendHorizontal />} {box === "note" ? "Lưu ghi chú" : "Gửi"}
          </Button>
        )}
      </div>
    </footer>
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

function PickMedia({ busy, onPick }: { busy: boolean; onPick: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Input
        ref={input}
        type="file"
        aria-label="Chọn ảnh hoặc video"
        accept={[...IMAGE_TYPES, ...VIDEO_TYPES].join()}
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
        className="text-xs max-md:h-10"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy ? <Spinner /> : <ImagePlus />} Ảnh/Video
      </Button>
    </>
  );
}

const MAX_TAGS = 10;

/** Thanh nhãn nhanh: bấm là gắn, bấm lại là gỡ. */
function QuickTags({ detail }: { detail: ConversationDetail }) {
  const qc = useQueryClient();
  const id = detail.conversation.id;
  const tags = useQuery({
    queryKey: queryKey("conversation.tags"),
    queryFn: () => unwrap(listConversationTags()),
  }).data?.items;
  const write = useTagWrite(id);
  const [doing, setDoing] = useState("");
  if (tags === undefined || tags.length === 0) return null;
  const own = new Set(detail.conversation.tags.map((t) => t.id));
  const toggle = async (t: ConversationTag) => {
    const on = !own.has(t.id);
    setDoing(t.id);
    const r = await write.run({ tagId: t.id, on });
    if (r.ok) toast.success(on ? `Đã gắn nhãn ${t.name}` : `Đã gỡ nhãn ${t.name}`);
    else failToast(on ? "Chưa gắn được nhãn" : "Chưa gỡ được nhãn", r.error);
    refreshConversation(qc, id);
  };
  return (
    <div role="group" aria-label="Nhãn nhanh" className="flex gap-1.5 overflow-x-auto @lg:flex-wrap">
      {[...tags]
        .sort((a, b) => a.sort - b.sort)
        .slice(0, MAX_TAGS)
        .map((t) => (
          <Button
            key={t.id}
            variant="outline"
            size="xs"
            aria-pressed={own.has(t.id)}
            disabled={write.pending}
            className={cn(
              "rounded-full px-2.5 max-md:h-9",
              own.has(t.id) && "border-primary bg-primary-soft text-primary-strong",
            )}
            onClick={() => void toggle(t)}
          >
            {write.pending && doing === t.id ? <Spinner /> : own.has(t.id) && <Check />} {t.name}
          </Button>
        ))}
    </div>
  );
}
