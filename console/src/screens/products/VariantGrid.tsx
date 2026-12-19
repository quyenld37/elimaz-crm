// Khối Biến thể của form sửa mẫu (Task 723, mẫu src/mau1812/ProductScreen.tsx: thẻ màu, size có ×, lưới SKU · giá ·
// tồn · mã vạch · nút Bán; điện thoại mỗi màu một thẻ). Logic từ VariantGrid cũ (Task 324, 513, 16/12): thêm màu/size
// bằng Enter hay rời ô sinh mọi tổ hợp còn thiếu; biến thể đã lưu không xóa, chỉ tắt "Bán" (Ngừng bán); × của màu/size
// chỉ khi không biến thể đã lưu nào dùng nó; thứ tự là thứ tự khách thấy trên web, dời trong cùng màu bằng ⋯ Đưa lên /
// Đưa xuống (điều phối chốt V1 #11: bỏ kéo thả); Tồn chỉ đọc (sửa ở Kho để sổ kho đúng). Khối "Giá" (PriceBulk): đặt
// cùng lúc giá bán, giá nhập cho cả mẫu hay một màu. Mọi thay đổi chỉ vào bản nháp, lưu cùng nút Lưu.
import { useState, type KeyboardEvent } from "react";
import { Link } from "react-router";
import { MoreHorizontal, Plus, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { OneLine, formatCount } from "../../shared/khung";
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

export interface VariantGridProps {
  draft: Draft;
  /** Lỗi theo khóa dòng (kiểm trước khi gửi và lỗi của máy chủ). */
  errors: Readonly<Record<string, RowErrors>>;
  /** Không sửa được (không có quyền, đang lưu). */
  disabled: boolean;
  /** Số có thể bán theo mã biến thể (cộng mọi kho được xem); không có thì cột Tồn ghi "—". */
  stock?: ReadonlyMap<string, number>;
  onChange: (d: Draft) => void;
}

/** "3 màu × 4 size = 12 biến thể" khi đủ tổ hợp, không thì "N biến thể". */
export function variantCountText(d: Draft): string {
  const n = d.rows.length;
  if (n > 0 && n === d.colors.length * d.sizes.length)
    return `${String(d.colors.length)} màu × ${String(d.sizes.length)} size = ${String(n)} biến thể`;
  return `${String(n)} biến thể`;
}

function OptionEditor({
  kind,
  draft,
  disabled,
  onChange,
}: {
  kind: OptionKind;
  draft: Draft;
  disabled: boolean;
  onChange: (d: Draft) => void;
}) {
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const list = kind === "color" ? draft.colors : draft.sizes;
  const word = KIND_TEXT[kind];
  const commit = () => {
    if (text.trim() !== "") onChange(addOption(draft, kind, text));
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    }
    if (e.key === "Escape") {
      setText("");
      setTyping(false);
    }
  };
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <span className="w-12 shrink-0 text-sm text-muted-foreground">{kind === "color" ? "Màu" : "Size"}</span>
      {list.map((v) => (
        <Badge key={v} variant="secondary" className="h-7 max-w-48 gap-1 px-2.5 text-small">
          <OneLine text={v} />
          {!disabled && canRemoveOption(draft, kind, v) && (
            <Button
              variant="ghost"
              size="icon-xs"
              className="-mr-1.5"
              aria-label={`Bỏ ${word} ${v}`}
              onClick={() => {
                onChange(removeOption(draft, kind, v));
              }}
            >
              <X />
            </Button>
          )}
        </Badge>
      ))}
      {!disabled &&
        (typing ? (
          <Input
            autoFocus
            className="h-7 w-32"
            placeholder={`Thêm ${word}`}
            aria-label={`Thêm ${word}`}
            maxLength={50}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
            }}
            onKeyDown={onKey}
            onBlur={() => {
              commit();
              setTyping(false);
            }}
          />
        ) : (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              setTyping(true);
            }}
          >
            <Plus />
            Thêm
          </Button>
        ))}
    </div>
  );
}

function stockOf(stock: ReadonlyMap<string, number> | undefined, r: VariantRow): number | undefined {
  return stock === undefined || r.id === undefined ? undefined : (stock.get(r.id) ?? 0);
}

function StockText({ n, long = false }: { n: number | undefined; long?: boolean }) {
  if (n === undefined) return <span className="text-muted-foreground">—</span>;
  if (n < 0) return <span className="font-mono text-destructive tabular-nums">Thiếu {formatCount(-n)}</span>;
  if (n === 0) return <span className="font-mono text-st-red-fg">{long ? "Hết hàng" : "Hết"}</span>;
  return (
    <span className={cn("font-mono tabular-nums", n < 5 && "text-st-amber-fg")}>
      {long ? `Tồn ${formatCount(n)}` : formatCount(n)}
    </span>
  );
}

function CellInput({
  label,
  value,
  error,
  placeholder,
  numeric,
  disabled,
  className,
  onChange,
}: {
  label: string;
  value: string;
  error: string | undefined;
  placeholder?: string;
  numeric?: boolean;
  disabled: boolean;
  className?: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <Input
        className={cn("h-8 font-mono", numeric === true && "tabular-nums", className)}
        aria-label={label}
        aria-invalid={error === undefined ? undefined : true}
        inputMode={numeric === true ? "numeric" : undefined}
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
      {error !== undefined && <span className="pt-0.5 text-xs text-destructive">{error}</span>}
    </div>
  );
}

function Margin({ r }: { r: VariantRow }) {
  const m = marginPct(r.price, r.costPrice);
  if (m === null) return null;
  return <span className={cn("text-xs", m < 0 ? "text-destructive" : "text-muted-foreground")}>Lãi gộp {m}%</span>;
}

function RowMenu({
  name,
  index,
  count,
  onMove,
}: {
  name: string;
  index: number;
  count: number;
  onMove: (to: number) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Thao tác của ${name}`}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          disabled={index === 0}
          onSelect={() => {
            onMove(index - 1);
          }}
        >
          Đưa lên
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={index === count - 1}
          onSelect={() => {
            onMove(index + 1);
          }}
        >
          Đưa xuống
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const nameOf = (r: VariantRow) => `${r.color} · ${r.size}`;

export function VariantGrid({ draft, errors, disabled, stock, onChange }: VariantGridProps) {
  const groups = colorGroups(draft);
  const patch = (key: string, p: RowPatch) => {
    onChange(setRow(draft, key, p));
  };
  const move = (key: string, to: number) => {
    onChange(moveInGroup(draft, key, to));
  };
  const selling = draft.rows.filter((r) => r.status === "active").length;
  const total =
    stock === undefined ? undefined : draft.rows.reduce((n, r) => n + Math.max(0, stockOf(stock, r) ?? 0), 0);
  const missing = missingCostCount(draft);
  const toggle = (r: VariantRow) => (
    <Switch
      checked={r.status === "active"}
      disabled={disabled || r.id === undefined}
      aria-label={`Bán ${nameOf(r)}`}
      title={r.id === undefined ? "Biến thể mới, lưu rồi mới tắt được" : undefined}
      onCheckedChange={(on) => {
        patch(r.key, { status: on ? "active" : "discontinued" });
      }}
    />
  );

  const menu = (r: VariantRow, i: number, count: number) =>
    !disabled && count > 1 ? (
      <RowMenu
        name={nameOf(r)}
        index={i}
        count={count}
        onMove={(to) => {
          move(r.key, to);
        }}
      />
    ) : null;

  // Bảng khi vùng đủ rộng (≥ 56rem: các cột cố định + cột SKU), không thì thẻ theo màu: khung chi tiết ở 1024–1280
  // hẹp hơn màn nên theo bề ngang của vùng chứa, không theo màn (máy dò vỡ 20/12: ô SKU bị ô Giá đè).
  return (
    <div className="@container flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <OptionEditor kind="color" draft={draft} disabled={disabled} onChange={onChange} />
        <OptionEditor kind="size" draft={draft} disabled={disabled} onChange={onChange} />
      </div>
      {draft.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Thêm màu và size để có biến thể.</p>
      ) : (
        <>
          {missing > 0 && (
            <Alert>
              <AlertDescription>
                {formatCount(missing)} biến thể đang bán chưa có giá nhập: chưa tính được lãi gộp.
                {disabled ? "" : " Nhập nhanh bằng khối Giá (đặt cùng lúc)."}
              </AlertDescription>
            </Alert>
          )}
          <div className="hidden overflow-hidden rounded-md border @4xl:block">
            <Table className="table-fixed">
              <TableHeader className="bg-muted/50">
                <TableRow className="h-row hover:bg-transparent">
                  <TableHead className="w-32 pl-3">Biến thể</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead className="w-32">Giá bán</TableHead>
                  <TableHead className="w-32">Giá nhập</TableHead>
                  <TableHead className="w-20 text-right">Tồn</TableHead>
                  <TableHead className="w-36">Mã vạch</TableHead>
                  <TableHead className="w-14 text-right">Bán</TableHead>
                  <TableHead className="w-10 pr-2">
                    <span className="sr-only">Thao tác</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.flatMap((g) =>
                  g.rows.map((r, i) => {
                    const e = errors[r.key] ?? {};
                    const name = nameOf(r);
                    return (
                      <TableRow
                        key={r.key}
                        className={cn("h-row align-top", r.status === "discontinued" && "text-muted-foreground")}
                      >
                        <TableCell className="py-1.5 pl-3">
                          <div className="flex min-w-0 flex-col leading-tight">
                            <OneLine text={r.color} className={i === 0 ? "font-medium" : "text-muted-foreground"} />
                            <span className="flex items-center gap-1">
                              {r.size}
                              {r.id === undefined && <Badge variant="outline">Mới</Badge>}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="py-1.5">
                          <CellInput
                            label={`SKU của ${name}`}
                            value={r.sku}
                            error={e.sku}
                            disabled={disabled}
                            onChange={(v) => {
                              patch(r.key, { sku: v });
                            }}
                          />
                        </TableCell>
                        <TableCell className="py-1.5">
                          <CellInput
                            numeric
                            label={`Giá bán của ${name}`}
                            value={r.price}
                            error={e.price}
                            placeholder="VD: 450000"
                            disabled={disabled}
                            onChange={(v) => {
                              patch(r.key, { price: v });
                            }}
                          />
                        </TableCell>
                        <TableCell className="py-1.5">
                          <CellInput
                            numeric
                            label={`Giá nhập của ${name}`}
                            value={r.costPrice}
                            error={e.costPrice}
                            placeholder="Chưa có"
                            disabled={disabled}
                            onChange={(v) => {
                              patch(r.key, { costPrice: v });
                            }}
                          />
                          <Margin r={r} />
                        </TableCell>
                        <TableCell className="py-1.5 pt-3 text-right">
                          <StockText n={stockOf(stock, r)} />
                        </TableCell>
                        <TableCell className="py-1.5">
                          <CellInput
                            label={`Mã vạch của ${name}`}
                            value={r.barcode}
                            error={e.barcode}
                            placeholder="Tự sinh khi lưu"
                            disabled={disabled}
                            onChange={(v) => {
                              patch(r.key, { barcode: v });
                            }}
                          />
                        </TableCell>
                        <TableCell className="py-1.5 pt-2.5 text-right">{toggle(r)}</TableCell>
                        <TableCell className="py-1.5 pr-2">{menu(r, i, g.rows.length)}</TableCell>
                      </TableRow>
                    );
                  }),
                )}
              </TableBody>
            </Table>
            <Foot n={draft.rows.length} selling={selling} total={total} />
          </div>

          <div className="flex flex-col gap-3 @4xl:hidden">
            {groups.map((g) => (
              <div key={g.color} className="overflow-hidden rounded-md border">
                <OneLine text={g.color} className="bg-muted/60 px-3 py-2 text-sm font-medium" />
                {g.rows.map((r, i) => {
                  const e = errors[r.key] ?? {};
                  const name = nameOf(r);
                  return (
                    <div key={r.key} className="flex flex-col gap-1.5 border-t px-3 py-2.5">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-medium">Size {r.size}</span>
                        {r.id === undefined && <Badge variant="outline">Mới</Badge>}
                        <span className="text-xs">
                          <StockText n={stockOf(stock, r)} long />
                        </span>
                        <span className="ml-auto flex items-center gap-1">
                          {toggle(r)}
                          {menu(r, i, g.rows.length)}
                        </span>
                      </div>
                      <div className="grid grid-cols-[1fr_7rem] gap-2">
                        <CellInput
                          label={`SKU của ${name}`}
                          value={r.sku}
                          error={e.sku}
                          disabled={disabled}
                          className="h-9 text-small"
                          onChange={(v) => {
                            patch(r.key, { sku: v });
                          }}
                        />
                        <CellInput
                          numeric
                          label={`Giá bán của ${name}`}
                          value={r.price}
                          error={e.price}
                          placeholder="Giá bán"
                          disabled={disabled}
                          className="h-9 text-small"
                          onChange={(v) => {
                            patch(r.key, { price: v });
                          }}
                        />
                      </div>
                      <div className="grid grid-cols-[1fr_7rem] gap-2">
                        <CellInput
                          label={`Mã vạch của ${name}`}
                          value={r.barcode}
                          error={e.barcode}
                          placeholder="Mã vạch: tự sinh"
                          disabled={disabled}
                          className="h-9 text-small"
                          onChange={(v) => {
                            patch(r.key, { barcode: v });
                          }}
                        />
                        <CellInput
                          numeric
                          label={`Giá nhập của ${name}`}
                          value={r.costPrice}
                          error={e.costPrice}
                          placeholder="Giá nhập"
                          disabled={disabled}
                          className="h-9 text-small"
                          onChange={(v) => {
                            patch(r.key, { costPrice: v });
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
            <Foot n={draft.rows.length} selling={selling} total={total} />
          </div>
        </>
      )}
    </div>
  );
}

function Foot({ n, selling, total }: { n: number; selling: number; total: number | undefined }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t bg-muted/40 px-3 py-2 text-xs text-muted-foreground max-md:rounded-md max-md:border">
      <span>
        {formatCount(n)} biến thể · {formatCount(selling)} đang bán
        {total !== undefined && (
          <>
            {" "}
            · tồn <span className="font-mono tabular-nums">{formatCount(total)}</span>
          </>
        )}
      </span>
      <span className="md:ml-auto">Thứ tự ở đây là thứ tự khách thấy trên web. Tồn sửa ở màn Kho (có sổ ghi).</span>
    </div>
  );
}

/** Khối "Giá": đặt cùng lúc giá bán, giá nhập cho cả mẫu hay một màu (chỉ đổi bản nháp, lưu cùng nút Lưu). */
export function PriceBulk({
  draft,
  disabled,
  onChange,
}: {
  draft: Draft;
  disabled: boolean;
  onChange: (d: Draft) => void;
}) {
  const [scope, setScope] = useState("all");
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const groups = colorGroups(draft);
  const apply = () => {
    onChange(bulkSet(draft, scope === "all" ? null : scope, { price, costPrice: cost }));
    setPrice("");
    setCost("");
  };
  const money = (label: string, value: string, set: (v: string) => void) => (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <InputGroup className="h-ctl">
        <InputGroupInput
          className="font-mono tabular-nums"
          inputMode="numeric"
          aria-label={`${label} cùng lúc`}
          placeholder="Để trống: giữ nguyên"
          value={value}
          disabled={disabled}
          onChange={(e) => {
            set(e.target.value);
          }}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupText>₫</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
    </Field>
  );
  return (
    <div className="grid items-end gap-4 md:grid-cols-[1fr_1fr_1fr_auto]" role="group" aria-label="Đặt giá cùng lúc">
      <Field>
        <FieldLabel>Áp cho</FieldLabel>
        <Select value={scope} onValueChange={setScope} disabled={disabled}>
          <SelectTrigger className="h-ctl! w-full" aria-label="Áp cho">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Cả mẫu ({formatCount(draft.rows.length)})</SelectItem>
            {groups.map((g) => (
              <SelectItem key={g.color} value={g.color}>
                Màu {g.color} ({formatCount(g.rows.length)})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {money("Giá bán", price, setPrice)}
      {money("Giá nhập", cost, setCost)}
      <Button
        variant="outline"
        className="h-ctl"
        disabled={disabled || draft.rows.length === 0 || (price.trim() === "" && cost.trim() === "")}
        onClick={apply}
      >
        Áp
      </Button>
    </div>
  );
}

/** Nút ⋯ "Đổi tồn" của khối Biến thể: sang Kho lập phiếu (chỉ khi có quyền lập phiếu kho). */
export function StockLinks() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          Đổi tồn
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link to="/kho/phieu/moi?kind=import">Nhập thêm hàng (phiếu nhập)</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/kho/phieu/moi?kind=adjust">Điều chỉnh tồn (phiếu điều chỉnh)</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
