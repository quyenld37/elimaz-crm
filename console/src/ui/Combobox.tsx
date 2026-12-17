// Ô chọn có tìm, thêm mới và chọn nhiều (Task 567, mockup mục 2) = Combobox của shadcn/ui (Task 704, dựng trên Base UI).
// Tìm không cần gõ dấu (lọc ở đây, tắt bộ lọc của Base UI). Không thấy thì cho thêm mới ngay (`onCreate`); việc tạo
// thật là của màn gọi. Bàn phím do Base UI lo: ↑↓ đi, Enter chọn, Esc đóng; chọn nhiều thì Backspace bỏ thẻ cuối.
import { Combobox as ComboboxPrimitive } from "@base-ui/react";
import { XIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Combobox as ShadCombobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  useComboboxAnchor,
} from "@/components/ui/combobox";
import { cn } from "./cn";
import { FieldShell, useField } from "./Field";
import { inpBox, OPT_META, SEL_ITEM } from "./fieldStyles";
import { foldVN } from "./fieldFormat";

export interface ComboOption {
  value: string;
  label: string;
  /** Chữ phụ bên phải (mã…). */
  meta?: string;
  disabled?: boolean;
}

interface CommonProps {
  label: string;
  hideLabel?: boolean;
  required?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
  placeholder?: string;
  options: ComboOption[];
  /** Có thì cuối danh sách hiện dòng thêm mới khi chữ gõ chưa trùng mục nào. */
  onCreate?: (text: string) => void;
  createLabel?: (text: string) => string;
}

// Mục đầu danh sách luôn được tô sẵn, Enter chọn ngay (như ô cũ; cần cho dòng "Thêm …"). Base UI nhận "always" nhưng
// kiểu của Combobox.Root chỉ khai boolean, nên truyền qua đối tượng rời.
const HIGHLIGHT_FIRST: Record<string, unknown> = { autoHighlight: "always" };

/** Giá trị của dòng "Thêm …" trong danh sách (không trùng mã thật nào). */
const CREATE = "__ui_create__";

/** Các giá trị hiện trong danh sách theo chữ đang gõ (lọc ở đây, không gõ dấu); dòng thêm mới ở cuối. */
function visible(options: ComboOption[], query: string, canCreate: boolean, exclude: ReadonlySet<string>): string[] {
  const q = foldVN(query.trim());
  const out = options
    .filter((o) => !exclude.has(o.value))
    .filter((o) => q === "" || foldVN(o.label).includes(q) || foldVN(o.meta ?? "").includes(q))
    .map((o) => o.value);
  if (canCreate && q !== "" && !options.some((o) => foldVN(o.label) === q)) out.push(CREATE);
  return out;
}

function useOptions(p: CommonProps) {
  const byValue = useMemo(() => new Map(p.options.map((o) => [o.value, o])), [p.options]);
  const [query, setQuery] = useState("");
  const createText = (t: string) => p.createLabel?.(t) ?? `Thêm "${t}"`;
  const item = (v: string) => {
    const o = byValue.get(v);
    return (
      <ComboboxItem
        key={v}
        value={v}
        data-value={v === CREATE ? undefined : v}
        disabled={o?.disabled === true}
        className={cn(SEL_ITEM, "justify-between", v === CREATE && "ui-opt-new border-t border-rule font-medium")}
      >
        <span>{v === CREATE ? createText(query.trim()) : (o?.label ?? v)}</span>
        {o?.meta !== undefined && <span className={OPT_META}>{o.meta}</span>}
      </ComboboxItem>
    );
  };
  const list = (
    <ComboboxContent className="font-body text-ink">
      <ComboboxEmpty className="ui-pop-empty text-small">Không có kết quả.</ComboboxEmpty>
      <ComboboxList className="max-h-[min(260px,var(--available-height))]">{(v: string) => item(v)}</ComboboxList>
    </ComboboxContent>
  );
  const track = (text: string, reason: string) => {
    if (reason === "input-change") setQuery(text);
    else if (reason === "item-press" || reason === "input-clear") setQuery("");
  };
  return { byValue, query, setQuery, track, list, labelOf: (v: string) => byValue.get(v)?.label ?? v };
}

export interface ComboboxProps extends CommonProps {
  value: string | null;
  onChange: (value: string | null) => void;
}

export function Combobox(p: ComboboxProps) {
  const o = useOptions(p);
  const f = useField(p, { empty: p.value === null, verb: "chọn" });
  const canCreate = p.onCreate !== undefined;
  // Mảng mục giữ cố định khi chữ gõ không đổi (Base UI tính lại danh sách khi mảng đổi).
  const items = useMemo(() => visible(p.options, o.query, canCreate, new Set()), [p.options, o.query, canCreate]);
  return (
    <FieldShell {...f.box} describedBy={f.box.noteId}>
      <ShadCombobox<string>
        items={items}
        filter={null}
        {...HIGHLIGHT_FIRST}
        value={p.value}
        itemToStringLabel={o.labelOf}
        disabled={p.disabled}
        onInputValueChange={(text, d) => {
          // Chỉ chữ người dùng gõ mới lọc; Base UI điền tên mục vừa chọn vào ô thì danh sách vẫn đủ.
          o.track(text, d.reason);
        }}
        onOpenChange={(open) => {
          if (!open) o.setQuery("");
        }}
        onValueChange={(v) => {
          if (v === CREATE) p.onCreate?.(o.query.trim());
          else p.onChange(v);
        }}
      >
        <ComboboxInput
          id={f.id}
          data-value={p.value ?? ""}
          placeholder={p.placeholder}
          disabled={p.disabled}
          className={cn(inpBox({ error: f.error !== undefined, disabled: p.disabled }), "ui-inp-sel w-full")}
          onBlur={f.touch}
          {...f.aria}
        />
        {o.list}
      </ShadCombobox>
    </FieldShell>
  );
}

export interface MultiSelectProps extends CommonProps {
  value: string[];
  onChange: (value: string[]) => void;
}

/** Chọn nhiều, mỗi mục thành thẻ có ×; Backspace khi ô trống bỏ thẻ cuối. */
export function MultiSelect(p: MultiSelectProps) {
  const o = useOptions(p);
  const anchor = useComboboxAnchor();
  const f = useField(p, { empty: p.value.length === 0, verb: "chọn" });
  const canCreate = p.onCreate !== undefined;
  const items = useMemo(
    () => visible(p.options, o.query, canCreate, new Set(p.value)),
    [p.options, o.query, canCreate, p.value],
  );
  return (
    <FieldShell {...f.box} describedBy={f.box.noteId}>
      <ShadCombobox<string, true>
        multiple
        items={items}
        filter={null}
        {...HIGHLIGHT_FIRST}
        value={p.value}
        itemToStringLabel={o.labelOf}
        disabled={p.disabled}
        inputValue={o.query}
        onInputValueChange={(text, d) => {
          o.track(text, d.reason);
        }}
        onValueChange={(next) => {
          if (next.includes(CREATE)) p.onCreate?.(o.query.trim());
          else p.onChange(next);
          o.setQuery("");
        }}
      >
        <ComboboxChips
          ref={anchor}
          className={cn(
            inpBox({ error: f.error !== undefined, disabled: p.disabled }),
            "ui-tagin h-auto flex-wrap gap-1 px-2 py-1",
          )}
        >
          {p.value.map((v) => (
            // Nút × của ComboboxChip gốc không có tên đọc được: tắt nó, gắn nút Bỏ có tên (vẫn là ChipRemove của Base UI).
            <ComboboxChip
              key={v}
              showRemove={false}
              className="ui-tag rounded-full border border-rule bg-paper pl-2.5 text-xs"
            >
              {o.labelOf(v)}
              <ComboboxPrimitive.ChipRemove
                aria-label={`Bỏ ${o.labelOf(v)}`}
                render={<Button variant="ghost" size="icon-xs" />}
                className="ui-tag-x -ml-1 text-muted-foreground"
              >
                <XIcon />
              </ComboboxPrimitive.ChipRemove>
            </ComboboxChip>
          ))}
          <ComboboxChipsInput
            id={f.id}
            placeholder={p.placeholder}
            disabled={p.disabled}
            className="ui-tagin-ctl min-h-[calc(var(--tap)-2px)] min-w-20 bg-transparent text-sm"
            onBlur={f.touch}
            {...f.aria}
          />
        </ComboboxChips>
        {o.list}
      </ShadCombobox>
    </FieldShell>
  );
}
