// Khối "Thuộc tính" và "Sản phẩm con": chọn màu, size thì mỗi màu × size một dòng. Máy tính là bảng, hẹp thì thẻ.
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowDown, Plus, Trash2 } from "lucide-react";
import type { Attribute } from "../../api";
import { Button } from "@/components/ui/button";
import { Field, FieldError } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { INPUT, MoneyInput, Section, Thumb, formatCount } from "../../shared/khung";
import { subscribeMedia } from "../../shared/media";
import {
  addOption,
  canRemoveOption,
  removeOption,
  removeRow,
  setRow,
  type Draft,
  type OptionKind,
  type RowPatch,
  type Validation,
  type VariantRow,
} from "./editRules";
import { AttributeForm } from "./AttributeForm";
import { setAll, type Change } from "./formBlocks";
import { ValuePicker, type Choice } from "./ValuePicker";

/** Thuộc tính màu, size của shop: chọn ở khối Sản phẩm con. */
const OPTION_CODES: Readonly<Record<OptionKind, string>> = { color: "color", size: "size" };

const byPosition = <T extends { position: number }>(xs: readonly T[]) =>
  [...xs].sort((a, b) => a.position - b.position);

type AddValue = (attribute: { id: string }, text: string, then: (c: Choice) => void) => void;

export function FormAttributes({
  attributes,
  draft,
  onDraft,
  adding,
  onAddValue,
  canPick,
  canCreate,
}: {
  attributes: readonly Attribute[];
  draft: Draft;
  onDraft: Change;
  /** Đang thêm giá trị mới. */
  adding: boolean;
  /** Không có quyền thêm giá trị: không truyền. */
  onAddValue?: AddValue | undefined;
  /** Chọn, bỏ giá trị cho sản phẩm (catalog.update). */
  canPick: boolean;
  /** Tạo thuộc tính mới. */
  canCreate: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const others = byPosition(attributes).filter((a) => !Object.values(OPTION_CODES).includes(a.code));
  return (
    <Section title="Thuộc tính" className="flex flex-col gap-4">
      {others.length === 0 && <p className="text-foreground-mid">Shop chưa có thuộc tính nào khác Màu sắc, Size.</p>}
      <fieldset disabled={!canPick} className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {others.map((a) => {
          const values = byPosition(a.values);
          const pick = (c: Choice) => {
            onDraft((d) => ({ ...d, attributeValueIds: [...d.attributeValueIds, c.id] }));
          };
          return (
            <ValuePicker
              key={a.id}
              label={a.name}
              noun={a.name.toLocaleLowerCase("vi")}
              options={values}
              selected={values.filter((v) => draft.attributeValueIds.includes(v.id)).map((v) => v.value)}
              busy={adding}
              onPick={pick}
              onRemove={(value) => {
                const drop = values.find((v) => v.value === value)?.id;
                onDraft({ ...draft, attributeValueIds: draft.attributeValueIds.filter((id) => id !== drop) });
              }}
              onAdd={
                onAddValue === undefined
                  ? undefined
                  : (text) => {
                      onAddValue(a, text, pick);
                    }
              }
            />
          );
        })}
      </fieldset>
      {canCreate && (
        <Button
          type="button"
          variant="outline"
          className="self-start max-md:h-11"
          onClick={() => {
            setCreating(true);
          }}
        >
          <Plus /> Tạo thuộc tính mới
        </Button>
      )}
      {creating && (
        <AttributeForm
          onClose={() => {
            setCreating(false);
          }}
          onSaved={() => {
            setCreating(false);
          }}
        />
      )}
    </Section>
  );
}

const TIGHT = "(width < 1100px)";
const onTight = subscribeMedia(TIGHT);
const isTight = () => typeof window.matchMedia === "function" && window.matchMedia(TIGHT).matches;

interface Column {
  id: string;
  label: string;
  width: string;
  head?: ReactNode;
  cell: (r: VariantRow) => ReactNode;
}

export function FormVariants({
  draft,
  onDraft,
  attributes,
  adding,
  onAddValue,
  canCost,
  withOpening,
  lockOpening,
  errors,
  thumbOf,
  canLater,
}: {
  /** Khối lượng, trạng thái từng dòng ghi bằng lệnh sửa biến thể (catalog.update). */
  canLater: boolean;
  draft: Draft;
  onDraft: Change;
  attributes: readonly Attribute[];
  adding: boolean;
  onAddValue?: AddValue | undefined;
  canCost: boolean;
  /** Có cột Tồn đầu (chỉ khi thêm mới, đủ quyền). */
  withOpening: boolean;
  /** Dòng tồn đầu đã ghi vào phiếu: không sửa được nữa. */
  lockOpening: boolean;
  errors: Validation | null;
  thumbOf: (color: string) => string | undefined;
}) {
  const tight = useSyncExternalStore(onTight, isTight);
  const [all, setAllText] = useState("");

  const picker = (kind: OptionKind, label: string, noun: string) => {
    const attribute = attributes.find((a) => a.code === OPTION_CODES[kind]);
    const selected = kind === "color" ? draft.colors : draft.sizes;
    const pick = (c: Choice) => {
      onDraft((d) => addOption(d, kind, c.value));
    };
    return (
      <ValuePicker
        label={label}
        noun={noun}
        options={byPosition(attribute?.values ?? [])}
        selected={selected}
        fixed={(v) => !canRemoveOption(draft, kind, v)}
        busy={adding}
        error={kind === "color" ? errors?.fields.colors : errors?.fields.sizes}
        onPick={pick}
        onRemove={(v) => {
          onDraft(removeOption(draft, kind, v));
        }}
        onAdd={
          attribute === undefined || onAddValue === undefined
            ? undefined
            : (text) => {
                onAddValue(attribute, text, pick);
              }
        }
      />
    );
  };

  const patch = (r: VariantRow, p: RowPatch) => {
    onDraft(setRow(draft, r.key, p));
  };
  const name = (r: VariantRow) => `${r.color} ${r.size}`;
  const withError = (node: ReactNode, error: string | undefined) => (
    <Field className="gap-1" data-invalid={error !== undefined}>
      {node}
      {error !== undefined && <FieldError className="text-xs whitespace-normal">{error}</FieldError>}
    </Field>
  );
  const text = (
    r: VariantRow,
    key: "sku" | "barcode" | "weight" | "opening",
    label: string,
    placeholder: string,
    numeric = false,
  ) => {
    const error = errors?.rows[r.key]?.[key];
    return withError(
      <Input
        aria-label={`${label} ${name(r)}`}
        aria-invalid={error !== undefined}
        inputMode={numeric ? "numeric" : "text"}
        className={cn(INPUT, numeric && "text-right tabular-nums")}
        placeholder={placeholder}
        disabled={(key === "opening" && lockOpening) || (key === "weight" && !canLater)}
        value={r[key]}
        onChange={(e) => {
          patch(r, { [key]: e.target.value });
        }}
      />,
      error,
    );
  };
  const money = (r: VariantRow, key: "price" | "costPrice", label: string) => {
    const error = errors?.rows[r.key]?.[key];
    return withError(
      <MoneyInput
        label={`${label} ${name(r)}`}
        placeholder="0"
        disabled={false}
        invalid={error !== undefined}
        value={r[key]}
        onChange={(v) => {
          patch(r, { [key]: v });
        }}
      />,
      error,
    );
  };

  const applyAll = () => {
    onDraft(setAll(draft, "opening", all));
  };
  const openingAll = (
    <InputGroup className={INPUT}>
      <InputGroupInput
        aria-label="Tồn đầu cho mọi dòng"
        placeholder="Cả cột"
        inputMode="numeric"
        className="text-right tabular-nums"
        disabled={lockOpening}
        value={all}
        onChange={(e) => {
          setAllText(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            applyAll();
          }
        }}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          aria-label="Điền tồn đầu cho mọi dòng"
          disabled={lockOpening}
          onClick={applyAll}
        >
          <ArrowDown />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );

  const columns: Column[] = [
    { id: "photo", label: "Ảnh", width: "w-14", cell: (r) => <Thumb src={thumbOf(r.color)} /> },
    { id: "color", label: "Màu", width: "w-24", cell: (r) => <span className="line-clamp-3">{r.color}</span> },
    { id: "size", label: "Size", width: "w-14", cell: (r) => r.size },
    { id: "sku", label: "Mã", width: "min-w-44", cell: (r) => text(r, "sku", "Mã", "Mã hàng") },
    { id: "barcode", label: "Mã vạch", width: "min-w-32", cell: (r) => text(r, "barcode", "Mã vạch", "Tự sinh") },
    ...(canCost
      ? [{ id: "cost", label: "Giá nhập", width: "w-32", cell: (r: VariantRow) => money(r, "costPrice", "Giá nhập") }]
      : []),
    { id: "price", label: "Giá bán", width: "w-32", cell: (r) => money(r, "price", "Giá bán") },
    ...(withOpening
      ? [
          {
            id: "opening",
            label: "Tồn đầu",
            width: "w-32",
            head: openingAll,
            cell: (r: VariantRow) => text(r, "opening", "Tồn đầu", "0", true),
          },
        ]
      : []),
    {
      id: "weight",
      label: "Khối lượng (g)",
      width: "w-24",
      cell: (r) => text(r, "weight", "Khối lượng", "VD: 250", true),
    },
    {
      id: "status",
      label: "Trạng thái",
      width: "w-32",
      cell: (r) => (
        <Select
          value={r.status}
          disabled={!canLater}
          onValueChange={(v) => {
            patch(r, { status: v === "discontinued" ? "discontinued" : "active" });
          }}
        >
          <SelectTrigger aria-label={`Trạng thái ${name(r)}`} className="w-full data-[size=default]:h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Đang bán</SelectItem>
            <SelectItem value="discontinued">Ngừng bán</SelectItem>
          </SelectContent>
        </Select>
      ),
    },
  ];
  const remove = (r: VariantRow) =>
    r.id === undefined && (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="max-md:size-11"
        aria-label={`Bỏ dòng ${name(r)}`}
        onClick={() => {
          onDraft(removeRow(draft, r.key));
        }}
      >
        <Trash2 />
      </Button>
    );

  return (
    <Section
      title="Sản phẩm con"
      aside={<span className="text-xs text-foreground-mid tabular-nums">{formatCount(draft.rows.length)} dòng</span>}
      className="flex flex-col gap-4"
    >
      <div className="grid gap-4 md:grid-cols-2">
        {picker("color", "Màu sắc", "màu")}
        {picker("size", "Kích thước", "size")}
      </div>
      {errors?.fields.variants !== undefined && <FieldError>{errors.fields.variants}</FieldError>}
      {draft.rows.length === 0 ? (
        <p className="text-foreground-mid">Chọn màu và size thì bảng sản phẩm con hiện ra ở đây.</p>
      ) : tight ? (
        <div className="flex flex-col gap-3">
          {withOpening && (
            <div className="flex items-center gap-3">
              <span className="text-small font-semibold text-foreground-mid">Tồn đầu</span>
              <div className="w-40">{openingAll}</div>
            </div>
          )}
          <ul className="grid gap-3 md:grid-cols-2">
            {draft.rows.map((r) => (
              <li key={r.key} className="flex flex-col gap-3 rounded-lg border p-3">
                <div className="flex items-center gap-3">
                  <Thumb src={thumbOf(r.color)} />
                  <span className="min-w-0 flex-1 font-semibold">
                    {r.color} · {r.size}
                  </span>
                  {remove(r)}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {columns
                    .filter((c) => !["photo", "color", "size"].includes(c.id))
                    .map((c) => (
                      <div key={c.id} className={cn("flex min-w-0 flex-col gap-1", c.id === "sku" && "col-span-2")}>
                        <span className="text-small font-semibold text-foreground-mid">{c.label}</span>
                        {c.cell(r)}
                      </div>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <Table>
          <TableHeader className="bg-muted">
            <TableRow>
              {columns.map((c) => (
                <TableHead
                  key={c.id}
                  className={cn("px-1.5 py-1.5 align-bottom text-small font-semibold text-foreground-mid", c.width)}
                >
                  {c.label}
                  {c.head !== undefined && <div className="mt-1 font-normal">{c.head}</div>}
                </TableHead>
              ))}
              <TableHead className="w-10">
                <span className="sr-only">Bỏ dòng</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {draft.rows.map((r) => (
              <TableRow key={r.key}>
                {columns.map((c) => (
                  <TableCell
                    key={c.id}
                    className={cn(
                      "px-1.5 py-1.5 whitespace-normal",
                      ["photo", "color", "size"].includes(c.id) ? "align-middle" : "align-top",
                    )}
                  >
                    {c.cell(r)}
                  </TableCell>
                ))}
                <TableCell className="px-1 py-1.5 align-top">{remove(r)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}
