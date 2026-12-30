// Tab Thiết kế mẫu in: chọn phiếu, soạn bên trái, bản xem trước bên phải. Nguồn thật là chuỗi mẫu; ô soạn và ô Mã nguồn
// là hai cách sửa cùng chuỗi đó.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Braces,
  Code,
  Italic,
  Lock,
  RotateCcw,
  Save,
  TriangleAlert,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { listWarehouses, savePrintTemplate, type SavePrintTemplateRequest } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  LockedItems,
  LockedMenu,
  PickField,
  Popup,
  PopupBody,
  PopupFooter,
  Section,
  TEXT_CONFLICT_NOT_LOADED,
  TEXT_LATER,
  failToast,
  isConflict,
  useDebounced,
} from "../../shared/khung";
import { PrintPreview } from "../../shared/in/PrintFrame";
import type { PrintKey, PrintKind, SavedPrintKey } from "../../shared/in/printTemplates";
import { sampleValues } from "../../shared/in/sample";
import { templatesKey, usePrintTemplates, type Keyword, type PrintTemplate } from "../../shared/in/shopTemplates";
import { useShopProfile } from "../../shared/shopProfile";
import { CompareDialog } from "./CompareDialog";
import { EditFrame, type Caret, type EditHandle, type Format } from "./EditFrame";
import { KeywordList } from "./KeywordList";
import { ALL_KINDS, LOCKED_TYPES, PAPER_TYPES, savedKey } from "./paperTypes";
import { scanTemplate } from "./templateCheck";
import { openBlocks, snippetOf } from "./templateRules";
import { historyKey } from "./TemplateHistory";

const TRIGGER = "w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11";
const FRAME = "h-[60dvh] min-h-96 lg:h-[calc(100dvh-16rem)]";
const FONT_SIZES = [7, 8, 9, 10, 11, 12, 14, 18, 24, 32];
const COPIES = [1, 2, 3, 4, 5].map((n) => ({ id: String(n), name: `${String(n)} bản` }));
const LOCKED_CARRIERS = ["Viettel Post", "Best Express", "Hãng khác"];
const LOCKED_TOOLS = ["Phông chữ", "Màu chữ", "Màu nền", "Danh sách", "Chèn bảng", "Chèn ảnh", "Chèn liên kết"];
/** Gõ liền tay thì Hoàn tác một lần lùi cả đoạn. */
const TYPING_GAP_MS = 800;
const MAX_UNDO = 50;

interface Draft {
  body: string;
  copies: number;
  /** Bản đang có lúc bắt đầu sửa: người khác lưu giữa chừng thì máy chủ báo 409. */
  version: number;
}

export function TemplateEditor({
  kind,
  template,
  canEdit,
  locked,
  header,
  onKind,
  onDirty,
}: {
  kind: PrintKind;
  /** Mẫu của shop; loại máy chủ chưa lưu (Hóa đơn bán lẻ) thì là mẫu gốc, chỉ xem. */
  template: Omit<PrintTemplate, "kind">;
  canEdit: boolean;
  /** Vì sao loại phiếu này chưa sửa được. */
  locked?: string;
  /** Đầu màn; nhận các nút của tab này. */
  header: (actions: ReactNode) => ReactNode;
  onKind: (k: PrintKey) => void;
  onDirty: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const templates = usePrintTemplates();
  const save = useWriteAction((key, b: SavePrintTemplateRequest & { kind: SavedPrintKey }) => {
    const { kind: to, ...body } = b;
    return unwrap(savePrintTemplate({ path: { kind: to }, body, headers: { "Idempotency-Key": key } }));
  });
  const edit = useRef<EditHandle>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const lastTyped = useRef(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [past, setPast] = useState<string[]>([]);
  const [source, setSource] = useState(false);
  const [caret, setCaret] = useState<Caret>(null);
  const [popup, setPopup] = useState<"words" | "reset" | "compare" | null>(null);
  /** Bản vừa sửa mà chưa lưu được vì người khác lưu trước. */
  const [mine, setMine] = useState<Draft | null>(null);

  const saved: Draft = { body: template.body ?? kind.body, copies: template.copies, version: template.version };
  const now = draft ?? saved;
  const dirty = now.body !== saved.body || now.copies !== saved.copies;
  const scan = scanTemplate(now.body, template.keywords);
  const busy = save.pending;

  useEffect(() => {
    onDirty(dirty || mine !== null);
  }, [dirty, mine, onDirty]);

  const change = (patch: Partial<Draft>) => {
    setDraft({ ...now, ...patch });
  };
  const changeBody = (body: string, typing: boolean) => {
    const at = Date.now();
    if (!typing || at - lastTyped.current > TYPING_GAP_MS) setPast((p) => [...p.slice(1 - MAX_UNDO), now.body]);
    lastTyped.current = typing ? at : 0;
    change({ body });
  };
  const undo = () => {
    const body = past.at(-1);
    if (body === undefined || busy) return;
    lastTyped.current = 0;
    setPast((p) => p.slice(0, -1));
    change({ body });
  };

  const send = async (body: string | null, copies: number, version: number, done: string) => {
    const to = savedKey(kind.key);
    if (to === undefined) return;
    const r = await save.run({ kind: to, body, copies, version });
    setPopup(null);
    if (r.ok) {
      qc.setQueryData<{ items: PrintTemplate[] }>(templatesKey, (old) =>
        old === undefined ? old : { items: old.items.map((t) => (t.kind === kind.key ? r.data : t)) },
      );
      void qc.invalidateQueries({ queryKey: historyKey });
      setDraft(null);
      setMine(null);
      toast.success(done);
      return;
    }
    if (!isConflict(r.error)) {
      failToast("Chưa lưu được mẫu in", refusal(r.error));
      return;
    }
    if ((await templates.refetch()).isError) {
      failToast("Chưa lưu được mẫu in", TEXT_CONFLICT_NOT_LOADED);
      return;
    }
    failToast(
      "Chưa lưu được mẫu in",
      "Người khác vừa lưu mẫu này. Ô soạn đã đổi sang bản mới, bản của bạn còn giữ ở khung vàng.",
    );
    setMine(now);
    setDraft(null);
    setPast([]);
  };

  const pick = (k: Keyword) => {
    const text = snippetOf(k);
    setPopup(null);
    if (!source) {
      edit.current?.insert(text);
      // Hộp từ khóa đóng xong mới trả con trỏ về ô soạn được, để gõ tiếp ngay sau từ vừa chèn.
      setTimeout(() => edit.current?.focus(), 50);
      return;
    }
    const el = area.current;
    if (el === null) return;
    const at = el.selectionStart;
    changeBody(now.body.slice(0, at) + text + now.body.slice(el.selectionEnd), false);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(at + text.length, at + text.length);
    }, 50);
  };

  const actions = canEdit && (
    <div className="flex gap-2 max-md:fixed max-md:inset-x-0 max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-md:z-10 max-md:border-t max-md:bg-background max-md:px-4 max-md:py-2">
      <Button
        variant="outline"
        size="lg"
        className="max-md:h-11 max-md:flex-1"
        disabled={busy || (template.body === null && now.body === kind.body)}
        onClick={() => {
          setPopup("reset");
        }}
      >
        <RotateCcw /> Về mẫu gốc
      </Button>
      <Button
        size="lg"
        className="max-md:h-11 max-md:flex-1 md:min-w-24"
        disabled={busy || !dirty || scan.words.length > 0 || scan.problem !== null}
        onClick={() => {
          void send(now.body === kind.body ? null : now.body, now.copies, now.version, "Đã lưu mẫu in");
        }}
      >
        {busy ? <Spinner /> : <Save />} Lưu
      </Button>
    </div>
  );

  return (
    <>
      {header(actions)}
      <Section title="Phiếu cần sửa" aside={<LockedItems items={["Hiển thị thêm thông tin"]} />}>
        <Choices
          kind={kind}
          copies={now.copies}
          canEdit={canEdit && !busy}
          onKind={onKind}
          onCopies={(copies) => {
            change({ copies });
          }}
        />
      </Section>
      {locked !== undefined && (
        <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-foreground-mid">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          {locked}
        </p>
      )}
      {mine !== null && (
        <Mine
          onCompare={() => {
            setPopup("compare");
          }}
          onTake={() => {
            setPast([now.body]);
            setDraft({ ...mine, version: saved.version });
            setMine(null);
          }}
          onDrop={() => {
            setMine(null);
          }}
        />
      )}
      <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-2">
        <Section
          title="Nội dung mẫu"
          className="flex flex-col gap-3 p-3 md:p-4"
          aside={!canEdit && <span className="text-small text-foreground-mid">Chỉ xem</span>}
        >
          {canEdit && (
            <Toolbar
              source={source}
              canDraw={!scan.broken}
              disabled={busy}
              canUndo={past.length > 0}
              onFormat={(f) => edit.current?.format(f)}
              onSize={(pt) => {
                if (edit.current?.fontSize(pt) !== true) toast.warning("Bôi đen chữ cần đổi cỡ trước");
              }}
              onUndo={undo}
              onWords={() => {
                if (source) {
                  const at = area.current?.selectionStart ?? null;
                  setCaret(at === null ? null : openBlocks(now.body.slice(0, at)));
                }
                setPopup("words");
              }}
              onSource={() => {
                setCaret(null);
                setSource(!source);
              }}
            />
          )}
          {source ? (
            <Textarea
              ref={area}
              aria-label="Mã nguồn của mẫu"
              placeholder="Mã HTML của mẫu"
              spellCheck={false}
              aria-invalid={scan.words.length > 0 || scan.problem !== null}
              className={`${FRAME} [field-sizing:fixed] resize-none font-mono text-small`}
              disabled={busy}
              value={now.body}
              onChange={(e) => {
                changeBody(e.target.value, true);
              }}
            />
          ) : (
            <EditFrame
              ref={edit}
              kind={kind}
              body={now.body}
              keywords={template.keywords}
              wrong={scan.words}
              readOnly={!canEdit}
              className={busy ? `${FRAME} pointer-events-none opacity-60` : FRAME}
              onChange={changeBody}
              onCaret={setCaret}
              onUndo={undo}
            />
          )}
          <Problems
            words={scan.words}
            problem={scan.problem}
            broken={source && scan.broken}
            keywords={template.keywords}
          />
          <p className="text-xs text-foreground-mid">
            Chữ trong {"{{ }}"} là từ khóa, lúc in được thay bằng thông tin của đơn. Khung nét đứt là phần lặp theo từng
            sản phẩm, hoặc phần chỉ hiện khi đơn có thông tin đó.
          </p>
        </Section>
        <Preview kind={kind} body={now.body} />
      </div>
      {popup === "words" && (
        <KeywordList
          keywords={template.keywords}
          caret={caret}
          onPick={pick}
          onClose={() => {
            setPopup(null);
          }}
        />
      )}
      {popup === "reset" && (
        <Popup
          icon={RotateCcw}
          tone="warning"
          title="Quay về mẫu gốc"
          text={`${kind.text}: bỏ mọi chỗ shop đã sửa`}
          busy={busy}
          onClose={() => {
            setPopup(null);
          }}
        >
          <PopupBody>
            <p>
              {template.body === null
                ? "Phần bạn đang sửa chưa lưu sẽ mất."
                : "Lần in sau dùng mẫu gốc của CRM. Mẫu shop đã lưu vẫn xem lại được ở tab Lịch sử mẫu in."}
            </p>
          </PopupBody>
          <PopupFooter
            confirm="Về mẫu gốc"
            icon={RotateCcw}
            busy={busy}
            onCancel={() => {
              setPopup(null);
            }}
            onConfirm={() => {
              if (template.body === null) {
                changeBody(kind.body, false);
                setPopup(null);
              } else void send(null, now.copies, now.version, "Đã về mẫu gốc");
            }}
          />
        </Popup>
      )}
      {popup === "compare" && mine !== null && (
        <CompareDialog
          title="Bản của bạn và bản mới"
          kind={kind}
          sides={[
            { name: "Bản mới, người khác vừa lưu", body: template.body },
            { name: "Bản bạn vừa sửa, chưa lưu", body: mine.body },
          ]}
          onClose={() => {
            setPopup(null);
          }}
        />
      )}
    </>
  );
}

/** Máy chủ từ chối mẫu thì gửi kèm `name` là chỗ sai: nói luôn chỗ đó. */
function refusal(e: unknown) {
  const at = e instanceof ApiError ? e.details.name : undefined;
  return typeof at === "string" && at !== "" ? `${errorMessage(e)}. Chỗ sai: ${at}` : e;
}

function Choices({
  kind,
  copies,
  canEdit,
  onKind,
  onCopies,
}: {
  kind: PrintKind;
  copies: number;
  canEdit: boolean;
  onKind: (k: PrintKey) => void;
  onCopies: (n: number) => void;
}) {
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  // Mẫu in dùng chung cả shop; ô Cửa hàng có như Nhanh, hiện sẵn kho đang dùng.
  const store = warehouses.data?.find((w) => w.status === "active");
  const type = PAPER_TYPES.find((t) => t.kinds.includes(kind.key));
  const pickKind = (key: string | undefined) => {
    const next = ALL_KINDS.find((k) => k.key === key);
    if (next !== undefined && next.key !== kind.key) onKind(next.key);
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      <PickField
        label="Cửa hàng"
        empty="Cửa hàng"
        value={store?.id ?? ""}
        options={store === undefined ? [] : [store]}
        disabled={store === undefined}
        className={TRIGGER}
        onChange={() => undefined}
      />
      <LockedSelect
        label="Loại phiếu"
        value={type?.key ?? ""}
        options={PAPER_TYPES}
        locked={LOCKED_TYPES}
        onChange={(v) => {
          const kinds = PAPER_TYPES.find((t) => t.key === v)?.kinds;
          pickKind(kinds?.at(-1));
        }}
      />
      <PickField
        label="Mẫu in"
        empty="Chọn khổ giấy"
        value={kind.key}
        options={ALL_KINDS.filter((k) => type?.kinds.includes(k.key)).map((k) => ({ id: k.key, name: k.text }))}
        disabled={false}
        className={TRIGGER}
        onChange={pickKind}
      />
      {type?.key === "gui" && (
        <LockedSelect
          label="Hãng vận chuyển"
          value="spx"
          options={[{ key: "spx", text: "SPX Express" }]}
          locked={LOCKED_CARRIERS}
          onChange={() => undefined}
        />
      )}
      <PickField
        label="Số bản in"
        empty="Chọn số bản"
        value={String(copies)}
        options={COPIES}
        disabled={!canEdit}
        className={TRIGGER}
        onChange={(v) => {
          onCopies(Number(v));
        }}
      />
    </div>
  );
}

/** Ô chọn có thêm các mục chưa làm, có ổ khóa. */
function LockedSelect({
  label,
  value,
  options,
  locked,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { key: string; text: string }[];
  locked: readonly string[];
  onChange: (v: string) => void;
}) {
  return (
    <Field className="gap-1.5">
      <FieldLabel>{label}</FieldLabel>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className={TRIGGER}>
          <SelectValue placeholder={`Chọn ${label.toLowerCase()}`} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.key} value={o.key}>
              {o.text}
            </SelectItem>
          ))}
          <SelectGroup>
            <SelectLabel>{TEXT_LATER}</SelectLabel>
            {locked.map((t) => (
              <SelectItem key={t} value={t} disabled>
                {t} <Lock aria-label="Đang khóa" className="size-3.5" />
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}

const FORMATS: readonly { key: Format; text: string; icon: LucideIcon }[] = [
  { key: "bold", text: "Đậm", icon: Bold },
  { key: "italic", text: "Nghiêng", icon: Italic },
  { key: "underline", text: "Gạch chân", icon: Underline },
  { key: "justifyLeft", text: "Canh trái", icon: AlignLeft },
  { key: "justifyCenter", text: "Canh giữa", icon: AlignCenter },
  { key: "justifyRight", text: "Canh phải", icon: AlignRight },
];

function Toolbar({
  source,
  canDraw,
  disabled,
  canUndo,
  onFormat,
  onSize,
  onUndo,
  onWords,
  onSource,
}: {
  source: boolean;
  /** Mã nguồn đang hỏng thì chưa quay lại ô soạn được. */
  canDraw: boolean;
  disabled: boolean;
  canUndo: boolean;
  onFormat: (f: Format) => void;
  onSize: (pt: number) => void;
  onUndo: () => void;
  onWords: () => void;
  onSource: () => void;
}) {
  return (
    <div role="toolbar" aria-label="Định dạng" className="flex flex-wrap items-center gap-1.5">
      {FORMATS.map((f) => (
        <Button
          key={f.key}
          variant="ghost"
          size="icon"
          className="max-md:size-11"
          aria-label={f.text}
          disabled={disabled || source}
          onClick={() => {
            onFormat(f.key);
          }}
        >
          <f.icon />
        </Button>
      ))}
      <Select
        value=""
        disabled={disabled || source}
        onValueChange={(v) => {
          if (v !== "") onSize(Number(v));
        }}
      >
        <SelectTrigger aria-label="Cỡ chữ" className="w-28 max-md:data-[size=default]:h-11">
          <SelectValue placeholder="Cỡ chữ" />
        </SelectTrigger>
        <SelectContent>
          {FONT_SIZES.map((n) => (
            <SelectItem key={n} value={String(n)}>
              {n} pt
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button variant="ghost" className="max-md:h-11" disabled={disabled || !canUndo} onClick={onUndo}>
        <Undo2 /> Hoàn tác
      </Button>
      <Button
        variant={source ? "secondary" : "ghost"}
        className="max-md:h-11"
        aria-pressed={source}
        disabled={disabled || (source && !canDraw)}
        onClick={onSource}
      >
        <Code /> Mã nguồn
      </Button>
      <LockedMenu label="Thêm" items={LOCKED_TOOLS} />
      <Button variant="outline" className="ml-auto max-md:h-11" disabled={disabled} onClick={onWords}>
        <Braces /> Từ khóa
      </Button>
    </div>
  );
}

function Problems({
  words,
  problem,
  broken,
  keywords,
}: {
  words: readonly string[];
  problem: string | null;
  /** Đang ở Mã nguồn và chưa quay lại ô soạn được. */
  broken: boolean;
  keywords: readonly Keyword[];
}) {
  if (words.length === 0 && problem === null) return null;
  const known = new Set(keywords.map((k) => k.key));
  const show = (list: readonly string[]) => list.map((w) => (/^\w+$/u.test(w) ? `{{${w}}}` : w)).join(", ");
  const strange = words.filter((w) => !known.has(w));
  const misplaced = words.filter((w) => known.has(w));
  return (
    <div role="alert" className="rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg">
      {strange.length > 0 && (
        <p>
          Không có từ khóa <b className="break-all">{show(strange)}</b>. Sửa lại, hoặc xóa rồi chọn ở nút Từ khóa.
        </p>
      )}
      {misplaced.length > 0 && (
        <p>
          Từ khóa <b className="break-all">{show(misplaced)}</b> đặt sai chỗ, hoặc khối thiếu đầu, cuối.
        </p>
      )}
      {problem !== null && <p className="break-words">Chưa lưu được: {problem}.</p>}
      {broken && <p>Sửa xong chỗ này mới quay lại ô soạn được.</p>}
    </div>
  );
}

function Preview({ kind, body }: { kind: PrintKind; body: string }) {
  const shop = useShopProfile();
  const [over, setOver] = useState(false);
  const shown = useDebounced(body, 300);
  const one = sampleValues(kind.key, shop.data);
  return (
    <Section
      title="Bản xem trước"
      className="flex flex-col gap-3 p-3 md:p-4"
      aside={<span className="text-small text-foreground-mid">{kind.text}, đơn mẫu</span>}
    >
      {over && (
        <p role="alert" className="flex items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Nội dung dài hoặc rộng hơn khổ giấy, phần thừa sẽ bị cắt hoặc sang tờ khác. Vẫn lưu được.
        </p>
      )}
      <PrintPreview
        kind={{ ...kind, body: shown }}
        values={Array.from({ length: kind.perSheet }, () => one)}
        className={FRAME}
        onOver={setOver}
      />
    </Section>
  );
}

function Mine({ onCompare, onTake, onDrop }: { onCompare: () => void; onTake: () => void; onDrop: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
      <p className="flex items-start gap-2 font-semibold">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        Người khác vừa lưu mẫu này, ô soạn đang là bản mới. Bản bạn vừa sửa chưa được lưu.
      </p>
      <div className="flex flex-wrap gap-2 text-foreground">
        <Button variant="outline" size="sm" className="max-md:h-11" onClick={onCompare}>
          So hai bản
        </Button>
        <Button variant="outline" size="sm" className="max-md:h-11" onClick={onTake}>
          Dùng bản của tôi
        </Button>
        <Button variant="outline" size="sm" className="max-md:h-11" onClick={onDrop}>
          Bỏ bản của tôi
        </Button>
      </div>
    </div>
  );
}
