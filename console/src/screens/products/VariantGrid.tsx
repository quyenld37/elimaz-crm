// Bảng biến thể màu × size của màn Sửa mẫu (kế hoạch M1 Task 324; mockup docs/mockups/m1/san-pham-sua.html, thẻ "Biến
// thể"). Thêm màu/size bằng Enter (hay rời ô) sinh dòng cho mọi tổ hợp còn thiếu; biến thể đã lưu không xóa, chỉ chuyển
// Ngừng bán; nút × của màu/size chỉ có khi không biến thể đã lưu nào dùng nó. Dưới 760 px mỗi dòng thành một thẻ.
// Cột Thứ tự (Task 513; mockup docs/mockups/m5/variant-order.html): kéo dòng (HTML5 như ImageManager), phím ↑ ↓ trên tay
// nắm, nút ↑ ↓ cho điện thoại; chỉ đổi bản nháp, nút Lưu gửi một lần sắp lại.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { VariantStatus } from "../../api";
import { DataTable, type DataColumn, type RowDrag } from "../../ui";
import {
  addOption,
  canRemoveOption,
  moveRow,
  removeOption,
  setRow,
  type Draft,
  type OptionKind,
  type RowErrors,
  type RowPatch,
  type VariantRow,
} from "./editRules";

const KIND_TEXT: Record<OptionKind, string> = { color: "màu", size: "size" };
const VARIANT_STATUS: Record<VariantStatus, string> = { active: "Đang bán", discontinued: "Ngừng bán" };

export interface VariantGridProps {
  draft: Draft;
  /** Lỗi theo khóa dòng (kiểm trước khi gửi và lỗi của máy chủ). */
  errors: Readonly<Record<string, RowErrors>>;
  readOnly: boolean;
  /** Một lần lưu đang chạy: khóa cả kéo thả (fieldset disabled chỉ khóa nút, ô). */
  busy?: boolean;
  onChange: (d: Draft) => void;
}

function OptionEditor({
  kind,
  draft,
  readOnly,
  onChange,
}: {
  kind: OptionKind;
  draft: Draft;
  readOnly: boolean;
  onChange: (d: Draft) => void;
}) {
  const [text, setText] = useState("");
  const list = kind === "color" ? draft.colors : draft.sizes;
  const word = KIND_TEXT[kind];
  const commit = () => {
    if (text.trim() === "") return;
    onChange(addOption(draft, kind, text));
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    }
  };
  return (
    <div className="v-opt">
      <span className="label">{kind === "color" ? "Màu" : "Size"}</span>
      <div className="opt-row">
        {list.map((v) => (
          <span className="ui-chip ui-chip-soft v-tag" key={v} title={v}>
            <span className="tag-t">{v}</span>
            {!readOnly && canRemoveOption(draft, kind, v) && (
              <button
                type="button"
                className="ui-chip-x"
                aria-label={`Bỏ ${word} ${v}`}
                onClick={() => {
                  onChange(removeOption(draft, kind, v));
                }}
              >
                ×
              </button>
            )}
          </span>
        ))}
        {!readOnly && (
          <input
            className="input"
            placeholder={`Thêm ${word}`}
            aria-label={`Thêm ${word}`}
            maxLength={50}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
            }}
            onKeyDown={onKey}
            onBlur={commit}
          />
        )}
      </div>
    </div>
  );
}

function Cell({
  label,
  name,
  value,
  error,
  placeholder,
  numeric,
  readOnly,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  error: string | undefined;
  placeholder?: string;
  numeric?: boolean;
  readOnly: boolean;
  onChange: (v: string) => void;
}) {
  const input = (
    <input
      className={`input${numeric === true ? " num" : ""}${error === undefined ? "" : " is-err"}`}
      aria-label={`${label} của ${name}`}
      aria-invalid={error === undefined ? undefined : true}
      inputMode={numeric === true ? "numeric" : undefined}
      placeholder={placeholder}
      value={value}
      disabled={readOnly}
      onChange={(e) => {
        onChange(e.target.value);
      }}
    />
  );
  if (error === undefined) return input;
  return (
    <span className="v-f">
      {input}
      <span className="field-err">{error}</span>
    </span>
  );
}

interface RowOrder {
  /** Không kéo được (chỉ xem hay đang lưu). */
  locked: boolean;
  index: number;
  count: number;
  moved: boolean;
  dragging: boolean;
  /** Dời dòng này tới chỗ to; keyboard: dời bằng phím trên tay nắm (giữ tiêu điểm). */
  onMove: (to: number, keyboard: boolean) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  /** Đang kéo một dòng khác: thả vào đây. */
  onDrop: (() => void) | null;
}

function OrderCell({ name, readOnly, o }: { name: string; readOnly: boolean; o: RowOrder }) {
  if (readOnly) return <span className="ord">{o.index + 1}</span>;
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    o.onMove(o.index + (e.key === "ArrowUp" ? -1 : 1), true);
  };
  return (
    <span className="v-ord">
      <button type="button" className="ibtn v-grip" aria-label={`Kéo để dời ${name}`} onKeyDown={onKey}>
        ⠿
      </button>
      <button
        type="button"
        className="ibtn"
        aria-label={`Đưa ${name} lên`}
        disabled={o.index === 0}
        onClick={() => {
          o.onMove(o.index - 1, false);
        }}
      >
        ↑
      </button>
      <button
        type="button"
        className="ibtn"
        aria-label={`Đưa ${name} xuống`}
        disabled={o.index === o.count - 1}
        onClick={() => {
          o.onMove(o.index + 1, false);
        }}
      >
        ↓
      </button>
    </span>
  );
}

function rowClassOf(row: VariantRow, hasErrors: boolean, order: RowOrder): string | undefined {
  return (
    [
      hasErrors ? "is-err" : row.status === "discontinued" ? "is-muted" : "",
      order.moved ? "is-moved" : "",
      order.dragging ? "is-drag" : "",
    ]
      .filter((c) => c !== "")
      .join(" ") || undefined
  );
}

function StatusCell({
  row,
  name,
  readOnly,
  onPatch,
}: {
  row: VariantRow;
  name: string;
  readOnly: boolean;
  onPatch: (p: RowPatch) => void;
}) {
  if (row.id === undefined) return <span className="small muted">Mới, chưa lưu</span>;
  return (
    <span className="select-wrap">
      <select
        aria-label={`Trạng thái của ${name}`}
        value={row.status}
        disabled={readOnly}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "active" || v === "discontinued") onPatch({ status: v });
        }}
      >
        {(["active", "discontinued"] as const).map((s) => (
          <option key={s} value={s}>
            {VARIANT_STATUS[s]}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Câu đếm ở góc thẻ: "2 màu × 3 size = 6 biến thể" khi đủ tổ hợp, không thì "N biến thể". */
export function variantCountText(d: Draft): string {
  const n = d.rows.length;
  if (n > 0 && n === d.colors.length * d.sizes.length)
    return `${String(d.colors.length)} màu × ${String(d.sizes.length)} size = ${String(n)} biến thể`;
  return `${String(n)} biến thể`;
}

export function VariantGrid({ draft, errors, readOnly, busy = false, onChange }: VariantGridProps) {
  const [dragging, setDragging] = useState<string | null>(null);
  // Dời bằng phím: React dời nút trong DOM có thể làm mất tiêu điểm; đặt lại vào tay nắm của dòng vừa dời.
  const focusKey = useRef<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = focusKey.current;
    if (k === null) return;
    focusKey.current = null;
    const tr = Array.from(frame.current?.querySelectorAll<HTMLTableRowElement>("tr[data-key]") ?? []).find(
      (r) => r.dataset.key === k,
    );
    tr?.querySelector<HTMLButtonElement>(".v-grip")?.focus();
  });
  const moved = new Set(draft.moved ?? []);
  const locked = readOnly || busy;
  const orderOf = (r: VariantRow, i: number): RowOrder => ({
    locked,
    index: i,
    count: draft.rows.length,
    moved: moved.has(r.key),
    dragging: dragging === r.key,
    onMove: (to, keyboard) => {
      onChange(moveRow(draft, i, to));
      if (keyboard) focusKey.current = r.key;
    },
    onDragStart: () => {
      setDragging(r.key);
    },
    onDragEnd: () => {
      setDragging(null);
    },
    onDrop:
      locked || dragging === null || dragging === r.key
        ? null
        : () => {
            const from = draft.rows.findIndex((x) => x.key === dragging);
            if (from >= 0) onChange(moveRow(draft, from, i));
            setDragging(null);
          },
  });
  const indexOf = new Map(draft.rows.map((r, i) => [r.key, i]));
  const orderFor = (r: VariantRow) => orderOf(r, indexOf.get(r.key) ?? 0);
  const nameOf = (r: VariantRow) => `${r.color} · ${r.size}`;
  const field = (
    r: VariantRow,
    label: string,
    key: "sku" | "barcode" | "price" | "costPrice",
    extra: { placeholder?: string; numeric?: boolean } = {},
  ) => (
    <Cell
      label={label}
      name={nameOf(r)}
      value={r[key]}
      error={errors[r.key]?.[key]}
      readOnly={readOnly}
      onChange={(v) => {
        onChange(setRow(draft, r.key, { [key]: v }));
      }}
      {...extra}
    />
  );
  const columns: DataColumn<VariantRow>[] = [
    {
      key: "order",
      header: "Thứ tự",
      width: "152px",
      cell: (r) => <OrderCell name={nameOf(r)} readOnly={readOnly} o={orderFor(r)} />,
    },
    { key: "name", header: "Biến thể", phone: "title", cell: (r) => <span className="v-name">{nameOf(r)}</span> },
    {
      key: "sku",
      header: "SKU *",
      width: "190px",
      cell: (r) => field(r, "SKU", "sku", { placeholder: "VD: DAM0123-DO-S" }),
    },
    {
      key: "barcode",
      header: "Barcode",
      width: "170px",
      cell: (r) =>
        field(r, "Barcode", "barcode", {
          numeric: true,
          placeholder: r.id === undefined ? "Tự sinh khi lưu" : "VD: 8934567890123",
        }),
    },
    {
      key: "price",
      header: "Giá bán *",
      width: "140px",
      cell: (r) => field(r, "Giá bán", "price", { numeric: true, placeholder: "VD: 450000" }),
    },
    {
      key: "cost",
      header: "Giá nhập",
      width: "140px",
      cell: (r) => field(r, "Giá nhập", "costPrice", { numeric: true, placeholder: "Không bắt buộc" }),
    },
    {
      key: "status",
      header: "Trạng thái",
      width: "150px",
      phone: "badge",
      cell: (r) => (
        <StatusCell
          row={r}
          name={nameOf(r)}
          readOnly={readOnly}
          onPatch={(p) => {
            onChange(setRow(draft, r.key, p));
          }}
        />
      ),
    },
  ];
  const rowDrag = (r: VariantRow): RowDrag => {
    const o = orderFor(r);
    const drop = o.onDrop;
    return {
      dataKey: r.key,
      draggable: o.locked ? undefined : true,
      onDragStart: o.locked ? undefined : o.onDragStart,
      onDragEnd: o.locked ? undefined : o.onDragEnd,
      onDragOver:
        drop === null
          ? undefined
          : (e) => {
              e.preventDefault();
            },
      onDrop:
        drop === null
          ? undefined
          : (e) => {
              e.preventDefault();
              drop();
            },
    };
  };
  return (
    <div className="card v-card p-card">
      <div className="row-between">
        <h2>Biến thể</h2>
        <span className="small muted">{variantCountText(draft)}</span>
      </div>
      <div className="v-opts">
        <OptionEditor kind="color" draft={draft} readOnly={readOnly} onChange={onChange} />
        <OptionEditor kind="size" draft={draft} readOnly={readOnly} onChange={onChange} />
      </div>
      {draft.rows.length === 0 ? (
        <p className="muted">Thêm màu và size để có biến thể.</p>
      ) : (
        <div className="vtbl" ref={frame}>
          <DataTable
            caption="Biến thể"
            columns={columns}
            rows={draft.rows}
            rowKey={(r) => r.key}
            rowClass={(r) => rowClassOf(r, errors[r.key] !== undefined, orderFor(r))}
            rowDrag={rowDrag}
          />
        </div>
      )}
      <p className="hint">
        {readOnly
          ? ""
          : "Thứ tự ở đây là thứ tự khách thấy trên website. Kéo ⠿ hoặc bấm ↑ ↓ để đổi (trên ⠿ dùng được phím mũi tên lên, xuống); thứ tự lưu cùng nút Lưu. "}
        Barcode để trống thì CRM tự sinh mã EAN-13 bắt đầu bằng 2 khi lưu; sửa được từng biến thể. Biến thể đã lưu không
        xóa, chỉ chuyển "Ngừng bán" (không lên đơn mới được, đơn cũ vẫn tra được); nút × ở màu, size chỉ bỏ được biến
        thể chưa lưu.
      </p>
    </div>
  );
}
