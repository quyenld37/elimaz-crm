// Bảng biến thể màu × size của màn Sửa mẫu (kế hoạch M1 Task 324; mockup docs/mockups/m1/san-pham-sua.html, thẻ "Biến
// thể"). Thêm màu/size bằng Enter (hay rời ô) sinh dòng cho mọi tổ hợp còn thiếu; biến thể đã lưu không xóa, chỉ chuyển
// Ngừng bán; nút × của màu/size chỉ có khi không biến thể đã lưu nào dùng nó. Dưới 760 px mỗi dòng thành một thẻ.
// Thứ tự (Task 513): kéo dòng (HTML5 như ImageManager), phím ↑ ↓ trên tay nắm, "Đưa lên / Đưa xuống" trong menu ⋯ của
// dòng; chỉ đổi bản nháp, nút Lưu gửi một lần sắp lại.
// 16/12 (mockup docs/mockups/ux-1612/san-pham.html, chủ shop duyệt): thẻ "Giá và tồn" lên đầu; biến thể nhóm theo màu
// (một bảng mỗi màu, dời chỉ trong màu); cột Lãi gộp tự tính, cột Tồn chỉ đọc (sửa ở Kho để sổ kho đúng); barcode sửa
// trong menu ⋯; "Đặt cùng lúc" giá bán, giá nhập cho cả mẫu hay một màu; khung báo biến thể chưa có giá nhập.
import { XIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import type { VariantStatus } from "../../api";
import {
  ActionMenu,
  Button,
  type DataColumn,
  DataTable,
  FormDialog,
  Input,
  Notice,
  type RowDrag,
  Select,
  ShadButton,
  TextField,
  Card,
  Tip,
} from "../../ui";
import {
  addOption,
  bulkSet,
  canRemoveOption,
  colorGroups,
  marginPct,
  missingCostCount,
  moveInGroup,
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
  /** Số có thể bán theo mã biến thể (cộng mọi kho được xem); không có (không có quyền xem kho) thì ẩn cột Tồn. */
  stock?: ReadonlyMap<string, number>;
  /** Đường sang Kho để đổi tồn (Phiếu kho mới); null khi không có quyền lập phiếu. */
  stockLinks?: { importHref: string; adjustHref: string } | null;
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
          <Tip text={v}>
            <span className="ui-chip ui-chip-soft v-tag" key={v}>
              <span className="tag-t">{v}</span>
              {!readOnly && canRemoveOption(draft, kind, v) && (
                <ShadButton
                  variant="ghost"
                  size="icon-xs"
                  type="button"
                  className="ui-chip-x"
                  aria-label={`Bỏ ${word} ${v}`}
                  onClick={() => {
                    onChange(removeOption(draft, kind, v));
                  }}
                >
                  <XIcon aria-hidden="true" />
                </ShadButton>
              )}
            </span>
          </Tip>
        ))}
        {!readOnly && (
          <Input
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
    <Input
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

function Grip({ name, o }: { name: string; o: RowOrder }) {
  if (o.locked) return null;
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    o.onMove(o.index + (e.key === "ArrowUp" ? -1 : 1), true);
  };
  return (
    <ShadButton
      variant="outline"
      size="icon"
      type="button"
      className="ibtn v-grip size-tap rounded-lg border-rule bg-paper"
      aria-label={`Kéo để dời ${name}`}
      onKeyDown={onKey}
    >
      ⠿
    </ShadButton>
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
    <Select
      label={`Trạng thái của ${name}`}
      hideLabel
      disabled={readOnly}
      value={row.status}
      onChange={(v) => {
        if (v === "active" || v === "discontinued") onPatch({ status: v });
      }}
      options={(["active", "discontinued"] as const).map((s) => ({ value: s, label: VARIANT_STATUS[s] }))}
    />
  );
}

/** Câu đếm ở góc thẻ: "2 màu × 3 size = 6 biến thể" khi đủ tổ hợp, không thì "N biến thể". */
export function variantCountText(d: Draft): string {
  const n = d.rows.length;
  if (n > 0 && n === d.colors.length * d.sizes.length)
    return `${String(d.colors.length)} màu × ${String(d.sizes.length)} size = ${String(n)} biến thể`;
  return `${String(n)} biến thể`;
}

const NUM = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

/** Ô "Đặt cùng lúc": giá bán, giá nhập cho cả mẫu hay một màu; chỉ đổi bản nháp (lưu cùng nút Lưu mẫu). */
function PriceBulk({ draft, onChange }: { draft: Draft; onChange: (d: Draft) => void }) {
  const [scope, setScope] = useState("");
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const groups = colorGroups(draft);
  const apply = () => {
    onChange(bulkSet(draft, scope === "" ? null : scope, { price, costPrice: cost }));
    setPrice("");
    setCost("");
  };
  return (
    <div className="v-bulk" role="group" aria-label="Đặt giá cùng lúc">
      <b className="v-bulk-t">Đặt cùng lúc</b>
      <Select
        label="Áp cho"
        hideLabel
        value={scope}
        options={[
          { value: "", label: `Cả mẫu (${String(draft.rows.length)})` },
          ...groups.map((g) => ({ value: g.color, label: `Màu ${g.color} (${String(g.rows.length)})` })),
        ]}
        onChange={setScope}
      />
      <TextField label="Giá bán cùng lúc" hideLabel value={price} placeholder="Giá bán" onChange={setPrice} />
      <TextField label="Giá nhập cùng lúc" hideLabel value={cost} placeholder="Giá nhập" onChange={setCost} />
      <Button variant="secondary" disabled={price.trim() === "" && cost.trim() === ""} onClick={apply}>
        Áp
      </Button>
    </div>
  );
}

export function VariantGrid({
  draft,
  errors,
  readOnly,
  busy = false,
  stock,
  stockLinks = null,
  onChange,
}: VariantGridProps) {
  const navigate = useNavigate();
  const [dragging, setDragging] = useState<string | null>(null);
  const [codeOf, setCodeOf] = useState<{ key: string; field: "sku" | "barcode"; value: string } | null>(null);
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
  const groups = colorGroups(draft);
  const orderOf = (r: VariantRow, rows: readonly VariantRow[]): RowOrder => {
    const i = rows.findIndex((x) => x.key === r.key);
    return {
      locked,
      index: i,
      count: rows.length,
      moved: moved.has(r.key),
      dragging: dragging === r.key,
      onMove: (to, keyboard) => {
        onChange(moveInGroup(draft, r.key, to));
        if (keyboard) focusKey.current = r.key;
      },
      onDragStart: () => {
        setDragging(r.key);
      },
      onDragEnd: () => {
        setDragging(null);
      },
      // Chỉ thả trong cùng màu (mỗi màu một bảng).
      onDrop:
        locked || dragging === null || dragging === r.key || !rows.some((x) => x.key === dragging)
          ? null
          : () => {
              onChange(moveInGroup(draft, dragging, i));
              setDragging(null);
            },
    };
  };
  const nameOf = (r: VariantRow) => `${r.color} · ${r.size}`;
  const field = (
    r: VariantRow,
    label: string,
    key: "price" | "costPrice",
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
  const columnsFor = (rows: readonly VariantRow[]): DataColumn<VariantRow>[] => [
    {
      key: "variant",
      header: "Size · SKU",
      phone: "title",
      cell: (r) => {
        const e = errors[r.key];
        return (
          <span className="v-var">
            <Grip name={nameOf(r)} o={orderOf(r, rows)} />
            <span className="v-var-t">
              <Tip text={nameOf(r)}>
                <span className="v-name">{r.size}</span>
              </Tip>
              <Tip text={r.sku}>
                <span className="v-sku-t">{r.sku === "" ? "Chưa có SKU" : r.sku}</span>
              </Tip>
              {e?.sku !== undefined && (
                <span className="field-err" aria-invalid="true">
                  SKU: {e.sku}
                </span>
              )}
              {e?.barcode !== undefined && (
                <span className="field-err" aria-invalid="true">
                  Barcode: {e.barcode}
                </span>
              )}
            </span>
          </span>
        );
      },
    },
    {
      key: "price",
      header: "Giá bán *",
      width: "124px",
      cell: (r) => field(r, "Giá bán", "price", { numeric: true, placeholder: "VD: 450000" }),
    },
    {
      key: "cost",
      header: "Giá nhập *",
      width: "124px",
      cell: (r) => (
        <span className={r.costPrice.trim() === "" && r.status === "active" ? "v-nocost" : undefined}>
          {field(r, "Giá nhập", "costPrice", { numeric: true, placeholder: "Chưa có" })}
        </span>
      ),
    },
    {
      key: "margin",
      header: "Lãi gộp",
      width: "84px",
      kind: "number",
      cell: (r) => {
        const m = marginPct(r.price, r.costPrice);
        return m === null ? (
          <Tip text={"Chưa đủ giá bán, giá nhập"}>
            <span className="muted">—</span>
          </Tip>
        ) : (
          <span className={m < 0 ? "v-loss" : "v-margin"}>{NUM.format(m)}%</span>
        );
      },
    },
    ...(stock === undefined
      ? []
      : [
          {
            key: "stock",
            header: "Tồn",
            width: "64px",
            kind: "number" as const,
            cell: (r: VariantRow) => {
              const n = r.id === undefined ? undefined : stock.get(r.id);
              return n === undefined ? (
                <span className="muted">—</span>
              ) : (
                <Tip text={"Có thể bán, cộng các kho"}>
                  <span className={n <= 0 ? "v-out" : undefined}>{NUM.format(n)}</span>
                </Tip>
              );
            },
          },
        ]),
    {
      key: "status",
      header: "Trạng thái",
      width: "148px",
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
    {
      key: "more",
      header: <span className="sr-only">Thao tác</span>,
      width: "48px",
      cell: (r) => {
        if (readOnly) return null;
        const o = orderOf(r, rows);
        return (
          <ActionMenu
            label={`Thao tác của ${nameOf(r)}`}
            disabled={busy}
            items={[
              {
                label: "Đưa lên",
                onSelect: () => {
                  o.onMove(o.index - 1, false);
                },
                ...(o.index === 0 ? { disabledReason: "đã ở đầu màu" } : {}),
              },
              {
                label: "Đưa xuống",
                onSelect: () => {
                  o.onMove(o.index + 1, false);
                },
                ...(o.index === o.count - 1 ? { disabledReason: "đã ở cuối màu" } : {}),
              },
              {
                label: `Sửa SKU: ${r.sku === "" ? "chưa có" : r.sku}`,
                onSelect: () => {
                  setCodeOf({ key: r.key, field: "sku", value: r.sku });
                },
              },
              {
                label: r.barcode === "" ? "Barcode: tự sinh khi lưu" : `Barcode: ${r.barcode}`,
                onSelect: () => {
                  setCodeOf({ key: r.key, field: "barcode", value: r.barcode });
                },
              },
            ]}
          />
        );
      },
    },
  ];
  const rowDrag =
    (rows: readonly VariantRow[]) =>
    (r: VariantRow): RowDrag => {
      const o = orderOf(r, rows);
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
  const missing = missingCostCount(draft);
  const stockOf = (rows: readonly VariantRow[]) =>
    stock === undefined
      ? null
      : rows.reduce((n, r) => n + Math.max(0, (r.id === undefined ? undefined : stock.get(r.id)) ?? 0), 0);
  const editing = codeOf === null ? undefined : draft.rows.find((r) => r.key === codeOf.key);
  const codeLabel = codeOf?.field === "sku" ? "SKU" : "Barcode";
  return (
    <Card className="v-card p-card">
      <div className="row-between">
        <h2>Giá và tồn</h2>
        <span className="v-head-r">
          <span className="small muted">{variantCountText(draft)}</span>
          {stockLinks !== null && (
            <ActionMenu
              label="Đổi tồn kho"
              triggerText="Đổi tồn"
              items={[
                {
                  label: "Nhập thêm hàng (phiếu nhập)",
                  onSelect: () => {
                    void navigate(stockLinks.importHref);
                  },
                },
                {
                  label: "Điều chỉnh tồn (phiếu điều chỉnh)",
                  onSelect: () => {
                    void navigate(stockLinks.adjustHref);
                  },
                },
              ]}
            />
          )}
        </span>
      </div>
      <div className="v-opts">
        <OptionEditor kind="color" draft={draft} readOnly={readOnly} onChange={onChange} />
        <OptionEditor kind="size" draft={draft} readOnly={readOnly} onChange={onChange} />
      </div>
      {missing > 0 && (
        <Notice tone="warn">
          {NUM.format(missing)} biến thể đang bán chưa có giá nhập: chưa tính được lãi gộp.
          {readOnly ? "" : " Nhập nhanh bằng ô Đặt cùng lúc."}
        </Notice>
      )}
      {!readOnly && draft.rows.length > 1 && <PriceBulk draft={draft} onChange={onChange} />}
      {draft.rows.length === 0 ? (
        <p className="muted">Thêm màu và size để có biến thể.</p>
      ) : (
        <div className="v-groups" ref={frame}>
          {groups.map((g) => {
            const sum = stockOf(g.rows);
            return (
              <section className="v-group" key={g.color} aria-label={`Màu ${g.color}`}>
                <div className="v-group-h">
                  <Tip text={g.color}>
                    <b>{g.color}</b>
                  </Tip>
                  <span className="small muted">
                    {NUM.format(g.rows.length)} biến thể{sum === null ? "" : ` · tồn ${NUM.format(sum)}`}
                  </span>
                </div>
                <div className="vtbl">
                  <DataTable
                    caption={`Biến thể màu ${g.color}`}
                    columns={columnsFor(g.rows)}
                    rows={g.rows}
                    rowKey={(r) => r.key}
                    rowClass={(r) => rowClassOf(r, errors[r.key] !== undefined, orderOf(r, g.rows))}
                    rowDrag={rowDrag(g.rows)}
                  />
                </div>
              </section>
            );
          })}
        </div>
      )}
      <p className="hint">
        {readOnly
          ? ""
          : "Thứ tự ở đây là thứ tự khách thấy trên website: kéo ⠿ (hay phím ↑ ↓ trên ⠿) hoặc dùng menu ⋯ để dời trong cùng màu; lưu cùng nút Lưu. "}
        Tồn là số có thể bán, chỉ đọc: đổi tồn bằng phiếu kho để sổ kho đúng. SKU, barcode sửa trong menu ⋯ (barcode để
        trống thì CRM tự sinh khi lưu). Biến thể đã lưu không xóa, chỉ chuyển "Ngừng bán"; nút × ở màu, size chỉ bỏ được
        biến thể chưa lưu.
      </p>
      <FormDialog
        open={editing !== undefined}
        title={editing === undefined ? codeLabel : `${codeLabel} của ${nameOf(editing)}`}
        submitLabel="Xong"
        onClose={() => {
          setCodeOf(null);
        }}
        onSubmit={() => {
          if (codeOf !== null) {
            const v = codeOf.value.trim();
            onChange(setRow(draft, codeOf.key, codeOf.field === "sku" ? { sku: v } : { barcode: v }));
          }
          setCodeOf(null);
        }}
      >
        <TextField
          label={codeLabel}
          value={codeOf?.value ?? ""}
          placeholder={
            codeOf?.field === "sku"
              ? "VD: DAM0123-DO-S"
              : editing?.id === undefined
                ? "Để trống: tự sinh khi lưu"
                : "VD: 8934567890123"
          }
          hint={
            codeOf?.field === "sku"
              ? "Chữ không dấu, số, dấu . _ -; không trùng mẫu khác. Lưu cùng nút Lưu mẫu."
              : "4–32 chữ không dấu, số. Lưu cùng nút Lưu mẫu."
          }
          onChange={(v) => {
            setCodeOf((c) => (c === null ? c : { ...c, value: v }));
          }}
        />
      </FormDialog>
    </Card>
  );
}
