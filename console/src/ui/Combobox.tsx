// Ô chọn có tìm, thêm mới và chọn nhiều (Task 567, mockup mục 2). Tìm không cần gõ dấu. Không thấy thì cho thêm mới
// ngay (`onCreate`); việc tạo thật là của màn gọi. Bàn phím: ↑↓ đi, Enter chọn, Esc đóng.
import { Popover } from "radix-ui";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "./cn";
import { FieldBox, useField } from "./Field";
import { CTL, OPT, OPT_ACTIVE, OPT_META, POP } from "./fieldStyles";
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

type Item = { kind: "option"; option: ComboOption } | { kind: "create"; text: string };

function buildItems(options: ComboOption[], query: string, onCreate: boolean, exclude: ReadonlySet<string>): Item[] {
  const q = foldVN(query.trim());
  const items: Item[] = options
    .filter((o) => !exclude.has(o.value))
    .filter((o) => q === "" || foldVN(o.label).includes(q) || foldVN(o.meta ?? "").includes(q))
    .map((option) => ({ kind: "option", option }));
  const text = query.trim();
  if (onCreate && text !== "" && !options.some((o) => foldVN(o.label) === q)) items.push({ kind: "create", text });
  return items;
}

function itemLabel(it: Item, createLabel?: (t: string) => string): string {
  return it.kind === "option" ? it.option.label : (createLabel?.(it.text) ?? `Thêm "${it.text}"`);
}

function Popup(props: {
  listId: string;
  items: Item[];
  active: number;
  createLabel?: (t: string) => string;
  selected: ReadonlySet<string>;
  onPick: (it: Item) => void;
}) {
  // Danh sách nổi bằng Radix Popover neo vào khung ô (ui/Field FieldBox): nằm ở lớp trên cùng, không bị bảng, thẻ, hộp
  // thoại cuộn cắt mất; hết chỗ phía dưới thì lật lên. Tiêu điểm ở lại ô gõ.
  const content = (body: ReactNode) => (
    <Popover.Content
      side="bottom"
      align="start"
      sideOffset={4}
      collisionPadding={8}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
      }}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
      }}
      className="z-70 w-(--radix-popover-trigger-width) font-body text-ink"
    >
      {body}
    </Popover.Content>
  );
  if (props.items.length === 0)
    return content(
      <div className={cn(POP, "ui-pop-empty block p-3 text-small text-muted-foreground")}>Không có kết quả.</div>,
    );
  return content(
    <ul
      className={cn(POP, "max-h-[min(260px,var(--radix-popover-content-available-height))]")}
      role="listbox"
      id={props.listId}
    >
      {props.items.map((it, i) => {
        const on = it.kind === "option" && props.selected.has(it.option.value);
        return (
          <li
            key={it.kind === "option" ? it.option.value : "create"}
            id={`${props.listId}-${String(i)}`}
            role="option"
            aria-selected={on}
            aria-disabled={it.kind === "option" && it.option.disabled === true ? true : undefined}
            className={cn(
              OPT,
              i === props.active && OPT_ACTIVE,
              on && "ui-opt-on font-semibold",
              it.kind === "create" && "ui-opt-new border-t border-rule font-medium",
            )}
            onMouseDown={(e) => {
              e.preventDefault();
              if (it.kind === "option" && it.option.disabled === true) return;
              props.onPick(it);
            }}
          >
            <span>{itemLabel(it, props.createLabel)}</span>
            {it.kind === "option" && it.option.meta !== undefined && <span className={OPT_META}>{it.option.meta}</span>}
          </li>
        );
      })}
    </ul>,
  );
}

/** Trạng thái mở/đi mũi tên chung của ô chọn có tìm. */
function useComboNav(count: number) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  /** ↑↓ mở danh sách (lần đầu) rồi đi qua các mục; trả true nếu đã xử lý phím. */
  const arrows = (e: KeyboardEvent<HTMLInputElement>): boolean => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return false;
    e.preventDefault();
    if (!open) {
      setOpen(true);
      setActive(0);
    } else if (count > 0) {
      setActive(e.key === "ArrowDown" ? Math.min(active + 1, count - 1) : Math.max(active - 1, 0));
    }
    return true;
  };
  return { listId, open, setOpen, active, setActive, arrows };
}

interface ComboInputProps {
  id: string;
  nav: ReturnType<typeof useComboNav>;
  items: Item[];
  value: string;
  className: string;
  placeholder?: string;
  disabled?: boolean;
  describedBy: Record<string, unknown>;
  onText: (text: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  onBlur: () => void;
}

function ComboInput(c: ComboInputProps) {
  const { nav } = c;
  const act = c.items[nav.active];
  return (
    <input
      id={c.id}
      role="combobox"
      type="text"
      className={c.className}
      autoComplete="off"
      aria-expanded={nav.open}
      aria-controls={nav.open && c.items.length > 0 ? nav.listId : undefined}
      aria-autocomplete="list"
      aria-activedescendant={nav.open && act !== undefined ? `${nav.listId}-${String(nav.active)}` : undefined}
      value={c.value}
      placeholder={c.placeholder}
      disabled={c.disabled}
      onMouseDown={() => {
        nav.setOpen(true);
      }}
      onChange={(e) => {
        c.onText(e.target.value);
        nav.setOpen(true);
        nav.setActive(0);
      }}
      onKeyDown={c.onKeyDown}
      onBlur={c.onBlur}
      {...c.describedBy}
    />
  );
}

export interface ComboboxProps extends CommonProps {
  value: string | null;
  onChange: (value: string | null) => void;
}

export function Combobox(p: ComboboxProps) {
  const [query, setQuery] = useState<string | null>(null);
  const selected = p.options.find((o) => o.value === p.value);
  const f = useField(p, {
    empty: p.value === null,
    verb: "chọn",
  });
  const none: ReadonlySet<string> = new Set();
  const items = buildItems(p.options, query ?? "", p.onCreate !== undefined, none);
  const nav = useComboNav(items.length);
  const chosen: ReadonlySet<string> = new Set(p.value === null ? [] : [p.value]);

  const close = () => {
    nav.setOpen(false);
    setQuery(null);
  };
  const pick = (it: Item) => {
    if (it.kind === "option" && it.option.disabled === true) return;
    if (it.kind === "option") p.onChange(it.option.value);
    else p.onCreate?.(it.text);
    close();
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (nav.arrows(e) || !nav.open) return;
    if (e.key === "Enter") {
      e.preventDefault();
      const it = items[nav.active];
      if (it !== undefined) pick(it);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };
  return (
    <FieldBox
      {...f.box}
      extra="ui-inp-sel"
      popup={
        nav.open ? (
          <Popup
            listId={nav.listId}
            items={items}
            active={nav.active}
            createLabel={p.createLabel}
            selected={chosen}
            onPick={pick}
          />
        ) : null
      }
    >
      <>
        <ComboInput
          id={f.id}
          nav={nav}
          items={items}
          value={query ?? (p.value === null ? "" : (selected?.label ?? p.value))}
          className={cn(CTL, "pr-5")}
          placeholder={p.placeholder}
          disabled={p.disabled}
          describedBy={f.aria}
          onText={setQuery}
          onKeyDown={onKey}
          onBlur={() => {
            close();
            f.touch();
          }}
        />
        <span
          className="ui-chev pointer-events-none absolute top-1/2 right-3 flex -translate-y-1/2 text-label"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={nav.open ? { transform: "rotate(180deg)" } : undefined}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </>
    </FieldBox>
  );
}

export interface MultiSelectProps extends CommonProps {
  value: string[];
  onChange: (value: string[]) => void;
}

/** Chọn nhiều, mỗi mục thành thẻ có ×; Backspace khi ô trống bỏ thẻ cuối. */
export function MultiSelect(p: MultiSelectProps) {
  const [query, setQuery] = useState("");
  const f = useField(p, {
    empty: p.value.length === 0,
    verb: "chọn",
  });
  const chosen: ReadonlySet<string> = new Set(p.value);
  const items = buildItems(p.options, query, p.onCreate !== undefined, chosen);
  const nav = useComboNav(items.length);
  const labelOf = (v: string) => p.options.find((o) => o.value === v)?.label ?? v;
  const add = (it: Item) => {
    if (it.kind === "option" && it.option.disabled === true) return;
    if (it.kind === "option") p.onChange([...p.value, it.option.value]);
    else p.onCreate?.(it.text);
    setQuery("");
    nav.setActive(0);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (nav.arrows(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      const it = items[nav.active];
      if (it !== undefined && (nav.open || query.trim() !== "")) add(it);
    } else if (e.key === "Escape" && nav.open) {
      e.preventDefault();
      nav.setOpen(false);
    } else if (e.key === "Backspace" && query === "" && p.value.length > 0) {
      p.onChange(p.value.slice(0, -1));
    }
  };
  return (
    <FieldBox
      {...f.box}
      extra="ui-tagin h-auto flex-wrap gap-1 px-2 py-1"
      popup={
        nav.open ? (
          <Popup
            listId={nav.listId}
            items={items}
            active={nav.active}
            createLabel={p.createLabel}
            selected={chosen}
            onPick={add}
          />
        ) : null
      }
    >
      <>
        {p.value.map((v) => (
          <span
            className="ui-tag inline-flex items-center gap-0.5 rounded-full border border-rule py-0 pr-1 pl-2.5 font-body text-xs leading-[1.8] font-medium whitespace-nowrap"
            key={v}
          >
            {labelOf(v)}
            <button
              type="button"
              className="ui-tag-x min-h-6 min-w-6 cursor-pointer border-0 bg-transparent [font:inherit] text-muted-foreground"
              aria-label={`Bỏ ${labelOf(v)}`}
              disabled={p.disabled}
              onClick={() => {
                p.onChange(p.value.filter((x) => x !== v));
              }}
            >
              ×
            </button>
          </span>
        ))}
        <ComboInput
          id={f.id}
          nav={nav}
          items={items}
          value={query}
          className={cn(CTL, "ui-tagin-ctl min-h-[calc(var(--tap)-2px)] min-w-20")}
          placeholder={p.placeholder}
          disabled={p.disabled}
          describedBy={f.aria}
          onText={setQuery}
          onKeyDown={onKey}
          onBlur={() => {
            nav.setOpen(false);
            setQuery("");
            f.touch();
          }}
        />
      </>
    </FieldBox>
  );
}
