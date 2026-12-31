// Mẫu trả lời trong ô soạn: gõ "/" (đầu ô hay sau dấu cách) hoặc bấm nút Mẫu. Chọn mẫu chỉ chèn chữ đã điền vào đúng
// bản nháp lúc bấm để nhân viên sửa, không bao giờ gửi.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { MessageSquareText, X } from "lucide-react";
import { Link } from "react-router";
import { listReplyTemplates, renderReplyTemplate, type ReplyTemplate } from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { INPUT, failToast, usePerms } from "../../../shared/khung";
import { drafts, type Box } from "./drafts";
import { idem } from "./messageWrites";
import {
  exposesPrivate,
  fillAt,
  matchTemplates,
  missingText,
  pickerEnter,
  readableBody,
  slashQuery,
  usableImages,
} from "./templateRules";

/** Bấm vào danh sách không lấy con trỏ khỏi ô soạn. */
const keepCaret = (e: { preventDefault: () => void }) => {
  e.preventDefault();
};

/** Safari báo phím của bộ gõ bằng keyCode 229. */
const IME_KEY = 229;

export interface TemplatePickerProps {
  conversationId: string;
  pageId: string;
  box: Box;
  /** Ô đang gửi được (không phải ghi chú, không khóa). */
  enabled: boolean;
  /** Đặt cả ảnh của mẫu vào ô soạn (tin nhắn; bình luận và nhắn riêng chỉ có chữ). */
  withImages: boolean;
  text: string;
  field: RefObject<HTMLTextAreaElement | null>;
  touch: boolean;
}

export function useTemplatePicker({
  conversationId,
  pageId,
  box,
  enabled,
  withImages,
  text,
  field,
  touch,
}: TemplatePickerProps) {
  const listId = useId();
  /** Con trỏ trong ô soạn, và ô soạn có đang được gõ không. */
  const [caret, setCaret] = useState<{ box: Box; at: number; focused: boolean }>();
  /** Vị trí dấu "/" đã bấm Esc hay đã chọn: không mở lại cho chính nó. */
  const [dismissed, setDismissed] = useState<{ box: Box; start: number }>();
  /** Danh sách mở bằng nút Mẫu, có ô tìm riêng. */
  const [manual, setManual] = useState<{ box: Box; query: string }>();
  const [pointed, setPointed] = useState({ query: "", index: 0 });
  const here = caret?.box === box ? caret : undefined;
  // Xóa dấu "/" đó rồi gõ lại thì mở lại.
  if (dismissed?.box === box && text[dismissed.start] !== "/") setDismissed(undefined);

  const byButton = enabled && manual?.box === box ? manual : undefined;
  const typed = enabled && byButton === undefined && here?.focused === true ? slashQuery(text, here.at) : null;
  const slash = typed !== null && !(dismissed?.box === box && dismissed.start === typed.start) ? typed : null;
  const open = byButton !== undefined || slash !== null;
  const query = byButton?.query ?? slash?.query ?? "";

  const list = useQuery({
    queryKey: queryKey("conversation.templates", pageId),
    queryFn: () => unwrap(listReplyTemplates({ query: { pageId } })),
    enabled: open,
  });
  const matches = matchTemplates(list.data?.items ?? [], query, pageId);
  const index = pointed.query === query ? Math.min(pointed.index, Math.max(matches.length - 1, 0)) : 0;
  const loading = list.data === undefined && !list.isError;

  const write = useWriteAction((key, b: { id: string; conversationId: string }) =>
    unwrap(
      renderReplyTemplate({
        path: { id: b.id },
        body: { conversationId: b.conversationId },
        headers: idem(key),
      }),
    ),
  );
  const boxNow = useRef(box);
  useEffect(() => {
    boxNow.current = box;
  });

  const close = () => {
    if (slash !== null) setDismissed({ box, start: slash.start });
    setManual(undefined);
  };

  const pick = async (t: ReplyTemplate) => {
    if (write.pending || drafts.filling(conversationId, box)) return;
    // Chốt chỗ chèn lúc bấm: hội thoại, bản nháp, đoạn "/…" hay con trỏ.
    const at = here?.at ?? text.length;
    const spot =
      slash === null
        ? { start: at, end: at, token: "" }
        : { start: slash.start, end: slash.end, token: text.slice(slash.start, slash.end) };
    close();
    if (!touch) field.current?.focus();
    const ticket = drafts.startFill(conversationId, box);
    const r = await write.run({ id: t.id, conversationId });
    if (!drafts.endFill(conversationId, box, ticket)) return;
    const title = `Chưa chèn được mẫu /${t.shortcut}`;
    if (!r.ok) {
      const missing = r.error instanceof ApiError && r.error.code === "template_variable_missing";
      failToast(title, missing && r.error instanceof ApiError ? missingText(r.error.details.name) : r.error);
      return;
    }
    const next = fillAt(drafts.text(conversationId, box), spot, r.data.text);
    if (next === null) {
      failToast(title, "Chữ trong ô soạn đã đổi, chọn lại mẫu.");
      return;
    }
    drafts.setText(conversationId, box, next.text);
    if (withImages) {
      const { list: pictures, lost } = usableImages(r.data.images);
      drafts.setImages(conversationId, pictures);
      if (lost > 0)
        failToast("Mẫu thiếu ảnh", `${String(lost)} ảnh của mẫu /${t.shortcut} đã mất, không gửi kèm được.`);
    }
    if (exposesPrivate(t.body)) drafts.markPrivate(conversationId, box);
    setCaret((c) => (c?.box === box ? { ...c, at: next.caret } : c));
    // Đợi ô soạn vẽ chữ mới rồi mới đặt con trỏ; đã sang bản nháp khác thì thôi.
    setTimeout(() => {
      const el = field.current;
      if (el === null || boxNow.current !== box) return;
      if (!touch) el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  };

  /** true: phím đã được danh sách dùng, ô soạn không xử lý nữa (nhất là Enter không gửi). */
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): boolean => {
    if (!open) return false;
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari chỉ báo phím của bộ gõ bằng keyCode 229.
    const { isComposing, keyCode } = e.nativeEvent;
    if (isComposing || keyCode === IME_KEY) return false;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      field.current?.focus();
      return true;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (matches.length === 0) return false;
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : matches.length - 1;
      setPointed({ query, index: (index + step) % matches.length });
      return true;
    }
    // Màn cảm ứng: Enter là xuống dòng, chọn mẫu bằng cách bấm.
    if (touch && byButton === undefined) return false;
    const enter = pickerEnter(
      { key: e.key, shiftKey: e.shiftKey, isComposing, keyCode },
      { loading, matches: matches.length, query },
    );
    if (enter === "pass") return false;
    e.preventDefault();
    const t = matches[index];
    if (enter === "pick" && t !== undefined) void pick(t);
    return true;
  };

  const active = matches[index];
  const activeId = open && active !== undefined ? `${listId}-${active.id}` : undefined;

  return {
    onKeyDown,
    /** Gọi khi ô soạn đổi chữ, đổi con trỏ, được chọn. */
    onCaret: (el: HTMLTextAreaElement) => {
      setCaret({ box, at: el.selectionStart, focused: document.activeElement === el });
    },
    onBlur: () => {
      setCaret((c) => (c === undefined ? c : { ...c, focused: false }));
    },
    fieldProps: {
      "aria-controls": open ? listId : undefined,
      "aria-activedescendant": activeId,
    },
    button: (
      <Button
        variant="outline"
        size="sm"
        className="text-xs max-md:h-11"
        aria-expanded={byButton !== undefined}
        disabled={write.pending}
        onClick={() => {
          setManual(byButton === undefined ? { box, query: "" } : undefined);
        }}
      >
        <MessageSquareText /> Mẫu
      </Button>
    ),
    list: open && (
      <TemplateList
        id={listId}
        items={matches}
        index={index}
        loading={loading}
        error={list.data === undefined && list.isError ? list.error : undefined}
        none={list.data?.items.length === 0}
        query={query}
        withImages={withImages}
        search={
          byButton === undefined
            ? undefined
            : {
                autoFocus: !touch,
                onChange: (q: string) => {
                  setManual({ box, query: q });
                },
                onKeyDown,
                onClose: close,
              }
        }
        onRetry={() => void list.refetch()}
        onPoint={(i) => {
          setPointed({ query, index: i });
        }}
        onPick={(t) => void pick(t)}
      />
    ),
  };
}

function TemplateList({
  id,
  items,
  index,
  loading,
  error,
  none,
  query,
  withImages,
  search,
  onRetry,
  onPoint,
  onPick,
}: {
  id: string;
  items: readonly ReplyTemplate[];
  index: number;
  loading: boolean;
  error: unknown;
  /** Trang này chưa có mẫu nào. */
  none: boolean;
  query: string;
  withImages: boolean;
  search:
    | {
        autoFocus: boolean;
        onChange: (q: string) => void;
        onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
        onClose: () => void;
      }
    | undefined;
  onRetry: () => void;
  onPoint: (i: number) => void;
  onPick: (t: ReplyTemplate) => void;
}) {
  const { can } = usePerms();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index, items.length]);
  const forbidden = error instanceof ApiError && error.status === 403;
  return (
    <div className="absolute inset-x-0 bottom-full z-30 mb-1 flex max-h-[min(18rem,40dvh)] flex-col overflow-hidden rounded-lg border bg-background shadow-lg">
      {search !== undefined && (
        <div className="flex shrink-0 items-center gap-2 border-b p-2">
          <Input
            aria-label="Tìm mẫu"
            placeholder="Tìm theo tên gọi tắt, tên mẫu"
            className={INPUT}
            autoFocus={search.autoFocus}
            aria-controls={id}
            onChange={(e) => {
              search.onChange(e.target.value);
            }}
            onKeyDown={search.onKeyDown}
          />
          <Button
            variant="ghost"
            size="icon-lg"
            className="max-md:size-11"
            aria-label="Đóng danh sách mẫu"
            onClick={search.onClose}
          >
            <X />
          </Button>
        </div>
      )}
      <div ref={box} id={id} role="listbox" aria-label="Mẫu trả lời" className="min-h-0 overflow-y-auto p-1">
        {items.map((t, i) => {
          const images = t.images?.length ?? 0;
          return (
            <Button
              key={t.id}
              id={`${id}-${t.id}`}
              role="option"
              aria-selected={i === index}
              tabIndex={-1}
              variant="ghost"
              className={cn(
                "h-auto w-full flex-col items-stretch gap-0 px-2 py-1.5 text-left font-normal whitespace-normal",
                i === index && "bg-muted",
              )}
              onMouseDown={keepCaret}
              onMouseMove={() => {
                if (i !== index) onPoint(i);
              }}
              onClick={() => {
                onPick(t);
              }}
            >
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="shrink-0 font-semibold text-primary-strong">/{t.shortcut}</span>
                <span className="truncate font-semibold">{t.title}</span>
              </span>
              <span className="line-clamp-2 text-xs break-words text-foreground-mid">{readableBody(t.body)}</span>
              {images > 0 && (
                <span className="text-xs text-muted-foreground">
                  {withImages ? `Kèm ${String(images)} ảnh` : `Chỉ chèn chữ, không kèm ${String(images)} ảnh`}
                </span>
              )}
            </Button>
          );
        })}
      </div>
      {loading ? (
        <p role="status" className="flex items-center gap-2 px-3 py-2.5 text-sm text-foreground-mid">
          <Spinner /> Đang tải mẫu
        </p>
      ) : error !== undefined ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
          {forbidden ? "Bạn chưa được xem mẫu trả lời" : "Chưa tải được mẫu trả lời"}
          {!forbidden && (
            <Button variant="outline" size="sm" className="max-md:h-11" onMouseDown={keepCaret} onClick={onRetry}>
              Thử lại
            </Button>
          )}
        </div>
      ) : (
        items.length === 0 && (
          <div role="status" className="px-3 py-2.5 text-sm text-foreground-mid">
            <p>{none ? "Chưa có mẫu trả lời nào" : `Không có mẫu khớp “${query}”`}</p>
            {search === undefined && query !== "" && <p className="text-xs">Bấm Esc nếu muốn gửi nguyên chữ.</p>}
            {none && can("conversation.settings") && (
              <Button asChild variant="link" className="h-auto px-0 text-primary-strong">
                <Link to="/settings/templates" onMouseDown={keepCaret}>
                  Thêm mẫu trong Cài đặt
                </Link>
              </Button>
            )}
          </div>
        )
      )}
    </div>
  );
}
