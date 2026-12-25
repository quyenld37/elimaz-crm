// Các dòng của danh sách sản phẩm. Máy tính: mỗi sản phẩm một nhóm, dòng cha (số cộng của các con) rồi mỗi màu, size một
// dòng. Điện thoại: mỗi sản phẩm một thẻ, bấm mở ra các màu và size. Chỉ xem, không đổi giá hay tồn.
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleSlash,
  Ellipsis,
  Lock,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import type { MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  type Columns,
  LockedItem,
  Money,
  StatusBadge,
  TEXT_LATER,
  Thumb,
  formatCount,
  thumbSrc,
} from "../../shared/khung";
import type { ProductRowApi, ProductSort, SaleStatus, VariantRowApi, VariantStock } from "../../shared/productRows";
import { SORT_OF, type ProductColumnId } from "./productColumns";
import { STATUS_CHIP, availableView, priceRange, priceText, sumStock } from "./productRules";

export interface SortState {
  sort: ProductSort;
  dir: "asc" | "desc";
}

export interface RowProps {
  /** Quyền sửa sản phẩm: không có thì menu dòng không có Sửa, Xóa. */
  canManage: boolean;
  canStock: boolean;
  onEdit: (id: string) => void;
  /** Hỏi lại rồi xóa. */
  onDelete: (row: ProductRowApi) => void;
  /** Mở chi tiết: bấm một dòng. */
  onOpen: (id: string) => void;
  /** Bấm Mã (có quyền kho): mở tab XNK của cả sản phẩm (variantId ""), hay của đúng một màu, size. */
  onMoves: (id: string, variantId: string) => void;
  picked: ReadonlySet<string>;
  toggle: (id: string, on: boolean) => void;
  /** Sản phẩm đang đổi trạng thái đóng, mở so với mặc định (máy tính mở, điện thoại đóng). */
  flipped: ReadonlySet<string>;
  flip: (id: string) => void;
}

/** Bấm chỗ trống của dòng thì mở chi tiết. Nút, ô tích, menu (kể cả menu vẽ ngoài dòng) và cột chứa chúng thì không. */
function opens(e: MouseEvent<HTMLElement>): boolean {
  const t = e.target;
  return t instanceof Element && e.currentTarget.contains(t) && t.closest("button, a, input, [data-no-open]") === null;
}

const STATUS_ICON: Readonly<Record<SaleStatus, LucideIcon>> = {
  draft: Sparkles,
  active: CircleCheck,
  discontinued: Ban,
  out_of_stock: CircleSlash,
};

function SaleBadge({ status }: { status: SaleStatus }) {
  const s = STATUS_CHIP[status];
  return (
    <StatusBadge hue={s.hue} icon={STATUS_ICON[status]}>
      {s.label}
    </StatusBadge>
  );
}

function RowMenu({ p, row }: { p: RowProps; row: ProductRowApi }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="max-md:size-9" aria-label={`Thao tác với ${row.code}`}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <LockedItem text="Khuyến mại" />
        {p.canManage && (
          <DropdownMenuItem
            onSelect={() => {
              p.onEdit(row.id);
            }}
          >
            Sửa
          </DropdownMenuItem>
        )}
        <LockedItem text="Xem trên website" />
        {p.canManage && (
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              p.onDelete(row);
            }}
          >
            Xóa
          </DropdownMenuItem>
        )}
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Available({ value }: { value: number }) {
  const v = availableView(value);
  return (
    <div className={cn(v.tone !== "normal" && "text-destructive")}>
      <div className={cn("font-semibold tabular-nums", v.tone === "zero" ? "text-sm whitespace-nowrap" : "text-base")}>
        {v.text}
      </div>
      {v.note !== undefined && <div className="text-xs whitespace-nowrap">{v.note}</div>}
    </div>
  );
}

export function Count({ n }: { n: number }) {
  return <span className={cn("tabular-nums", n < 0 && "text-destructive")}>{formatCount(n)}</span>;
}

const Dash = () => <span className="text-foreground-mid">—</span>;

function Range({ values }: { values: readonly (number | undefined)[] }) {
  const r = priceRange(values);
  if (r.minPrice === undefined || r.maxPrice === undefined) return <Dash />;
  if (r.minPrice === r.maxPrice) return <Money value={r.minPrice} />;
  return (
    <>
      <Money value={r.minPrice} />
      <div className="whitespace-nowrap">
        – <Money value={r.maxPrice} />
      </div>
    </>
  );
}

/** Mã của một dòng: có quyền xem kho thì bấm ra lịch sử xuất nhập; không thì là chữ thường. */
function Code({ p, row, v }: { p: RowProps; row: ProductRowApi; v?: VariantRowApi | undefined }) {
  const code = v === undefined ? row.code : v.sku;
  if (!p.canStock) return code;
  return (
    <Button
      variant="link"
      aria-label={`Xem xuất nhập kho của ${code}`}
      className="h-auto max-w-full shrink justify-start p-0 text-left font-[inherit] break-all whitespace-normal text-primary-strong [font-size:inherit]"
      onClick={() => {
        p.onMoves(row.id, v?.id ?? "");
      }}
    >
      {code}
    </Button>
  );
}

const STOCK_CELLS: Partial<Record<ProductColumnId, keyof VariantStock>> = {
  onHand: "onHand",
  inTransit: "inTransit",
  onShelf: "onShelf",
  damaged: "damaged",
  held: "held",
};

/** Ô của dòng cha (v bỏ trống) hay của một màu, size. */
function Cell({
  id,
  row,
  v,
  p,
  c,
}: {
  id: ProductColumnId;
  row: ProductRowApi;
  v?: VariantRowApi | undefined;
  p: RowProps;
  c: Columns<ProductColumnId>;
}) {
  const stock = v === undefined ? sumStock(row.variants) : v.stock;
  const key = STOCK_CELLS[id];
  if (key !== undefined) return stock === undefined ? <Dash /> : <Count n={stock[key]} />;
  const closed = p.flipped.has(row.id);
  const Arrow = closed ? ChevronRight : ChevronDown;
  switch (id) {
    case "pick":
      return v === undefined ? (
        <Checkbox
          aria-label={`Chọn sản phẩm ${row.code}`}
          checked={p.picked.has(row.id)}
          onCheckedChange={(on) => {
            p.toggle(row.id, on === true);
          }}
        />
      ) : null;
    case "id":
      return <div className="break-all tabular-nums">{v === undefined ? row.code : v.sku}</div>;
    case "image":
      return v === undefined ? <Thumb src={thumbSrc(row.cover)} /> : null;
    case "barcode":
      return <div className="text-xs break-all tabular-nums">{v?.barcode}</div>;
    case "code":
      return (
        <>
          <div className={cn("break-all tabular-nums", v === undefined ? "font-semibold" : "text-xs")}>
            <Code p={p} row={row} v={v} />
          </div>
          {v !== undefined && !c.has("barcode") && (
            <div className="text-xs break-all text-foreground-mid tabular-nums">{v.barcode}</div>
          )}
        </>
      );
    case "name":
      return v === undefined ? (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-expanded={!closed}
            aria-label={`${closed ? "Mở" : "Thu gọn"} ${row.code}`}
            onClick={() => {
              p.flip(row.id);
            }}
          >
            <Arrow />
          </Button>
          <div className="min-w-0">
            {/* Nút để mở chi tiết bằng bàn phím. */}
            <Button
              variant="ghost"
              className="h-auto w-full shrink justify-start p-0 text-left font-semibold whitespace-normal hover:bg-transparent"
              onClick={() => {
                p.onOpen(row.id);
              }}
            >
              <span className="line-clamp-3">{row.name}</span>
            </Button>
            {/* Cột Mã, Bán màn tự ẩn vì hẹp: nội dung nằm ở đây. */}
            {c.folded("code") && (
              <div className="text-xs break-all text-foreground-mid tabular-nums">
                <Code p={p} row={row} />
              </div>
            )}
            {c.folded("sale") && <SaleBadge status={row.status} />}
          </div>
        </div>
      ) : (
        <div className="pl-7">
          {[v.color, v.size].filter((x) => x !== "").join(" · ")}
          {c.folded("code") && (
            <div className="text-xs break-all text-foreground-mid tabular-nums">
              <Code p={p} row={row} v={v} />
            </div>
          )}
          {v.status === "discontinued" && <div className="text-xs text-foreground-mid">Ngừng bán</div>}
        </div>
      );
    case "cost":
      if (v === undefined) return <Range values={row.variants.map((x) => x.avgCost)} />;
      return v.avgCost === undefined ? <Dash /> : <Money value={v.avgCost} />;
    case "price":
      return v === undefined ? <Range values={row.variants.map((x) => x.price)} /> : <Money value={v.price} />;
    case "available":
      return stock === undefined ? <Dash /> : <Available value={stock.available} />;
    case "sale":
      return v === undefined ? <SaleBadge status={row.status} /> : null;
    case "menu":
      return v === undefined ? <RowMenu p={p} row={row} /> : null;
    default:
      return null;
  }
}

const ALIGN: Partial<Record<ProductColumnId, string>> = {
  pick: "pl-3",
  cost: "text-right",
  price: "text-right",
  onHand: "text-right",
  inTransit: "text-right",
  onShelf: "text-right",
  damaged: "text-right",
  held: "text-right",
  available: "text-right",
  sale: "pl-3",
};

function Head({
  id,
  label,
  sorted,
  onSort,
}: {
  id: ProductColumnId;
  label: string;
  sorted: SortState | undefined;
  onSort: (s: ProductSort) => void;
}) {
  const sort = SORT_OF[id];
  if (id === "menu") return <span className="sr-only">{label}</span>;
  if (id === "sale") {
    return (
      <span className="inline-flex items-center gap-1">
        {label} <Lock aria-label="Đổi nhanh trạng thái đang khóa" className="size-3.5" />
      </span>
    );
  }
  if (sort === undefined) return label;
  const on = sorted?.sort === sort ? sorted.dir : undefined;
  const Arrow = on === "asc" ? ArrowUp : on === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <Button
      variant="ghost"
      className={cn(
        "h-auto gap-1 p-0 text-small font-semibold text-inherit",
        on !== undefined && "text-primary-strong",
      )}
      onClick={() => {
        onSort(sort);
      }}
    >
      {label}
      <Arrow className={cn("size-3.5", on === undefined && "text-muted-foreground")} />
    </Button>
  );
}

export function DesktopTable({
  rows,
  columns: c,
  measure,
  sorted,
  onSort,
  onPickAll,
  ...p
}: RowProps & {
  rows: readonly ProductRowApi[];
  columns: Columns<ProductColumnId>;
  measure: Columns<ProductColumnId>["measure"];
  sorted: SortState | undefined;
  onSort: (s: ProductSort) => void;
  onPickAll: (on: boolean) => void;
}) {
  const n = rows.filter((r) => p.picked.has(r.id)).length;
  return (
    <div ref={measure}>
      {/* Kẻ nằm ở từng ô (border-separate): kẻ của dòng không đi theo cột ghim khi cuộn. */}
      <Table className="table-fixed border-separate border-spacing-0" style={{ minWidth: c.total }}>
        <TableHeader className="sticky top-0 z-10 bg-muted">
          <TableRow className="bg-inherit hover:bg-inherit">
            {c.shown.map((col) => (
              <TableHead
                key={col.id}
                style={{ ...col.style, width: col.width }}
                aria-sort={
                  sorted !== undefined && SORT_OF[col.id] === sorted.sort
                    ? sorted.dir === "asc"
                      ? "ascending"
                      : "descending"
                    : undefined
                }
                className={cn(
                  "border-b text-small font-semibold whitespace-normal text-foreground-mid",
                  ALIGN[col.id],
                  col.className,
                )}
              >
                {col.id === "pick" ? (
                  <Checkbox
                    aria-label="Chọn cả trang"
                    checked={n === rows.length ? true : n > 0 ? "indeterminate" : false}
                    onCheckedChange={(v) => {
                      onPickAll(v === true);
                    }}
                  />
                ) : (
                  <Head id={col.id} label={col.label} sorted={sorted} onSort={onSort} />
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {rows.map((row) => {
          const lines = [undefined, ...(p.flipped.has(row.id) ? [] : row.variants)];
          return (
            <TableBody
              key={row.id}
              // Nền phải đặc: cột ghim lấy nền này để che phần cuộn bên dưới.
              className={cn("bg-card", p.picked.has(row.id) && "bg-primary-soft")}
            >
              {lines.map((v, i) => (
                <TableRow
                  key={v?.id ?? row.id}
                  className="cursor-pointer border-0 bg-inherit transition-none hover:bg-muted has-aria-expanded:bg-inherit has-aria-expanded:hover:bg-muted"
                  onClick={(e) => {
                    if (opens(e)) p.onOpen(row.id);
                  }}
                >
                  {c.shown.map((col) => (
                    <TableCell
                      key={col.id}
                      style={col.style}
                      data-no-open={col.id === "pick" || col.id === "menu" ? true : undefined}
                      className={cn(
                        "align-middle whitespace-normal",
                        v === undefined ? "py-2.5" : "py-1.5",
                        // Màu, size trong cùng sản phẩm ngăn bằng kẻ mảnh, nhạt hơn kẻ giữa hai sản phẩm.
                        i < lines.length - 1 ? "border-b" : "border-b border-input",
                        ALIGN[col.id],
                        col.className,
                      )}
                    >
                      <Cell id={col.id} row={row} v={v} p={p} c={c} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          );
        })}
      </Table>
    </div>
  );
}

export function PhoneCard({ row, ...p }: RowProps & { row: ProductRowApi }) {
  const open = p.flipped.has(row.id);
  const Arrow = open ? ChevronDown : ChevronRight;
  const total = sumStock(row.variants);
  return (
    <li className="p-3">
      <div className="flex items-start gap-2">
        <Button
          variant="ghost"
          className="h-auto min-w-0 flex-1 shrink items-start justify-start gap-3 p-0 text-left font-normal whitespace-normal hover:bg-transparent"
          onClick={() => {
            p.onOpen(row.id);
          }}
        >
          <Thumb src={thumbSrc(row.cover)} className="size-14" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 font-semibold">{row.name}</span>
            <span className="block text-xs break-all text-foreground-mid tabular-nums">{row.code}</span>
            <span className="block tabular-nums">{priceText(priceRange(row.variants.map((v) => v.price)))}</span>
          </span>
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-9"
          aria-expanded={open}
          aria-label={`${open ? "Thu gọn" : "Mở"} ${row.code}`}
          onClick={() => {
            p.flip(row.id);
          }}
        >
          <Arrow className="text-muted-foreground" />
        </Button>
        <RowMenu p={p} row={row} />
      </div>
      <div className="mt-2 flex items-center justify-between gap-3">
        <SaleBadge status={row.status} />
        {p.canStock && (
          <div className="flex items-center gap-2 text-xs text-foreground-mid">
            Có thể bán <Available value={total.available} />
          </div>
        )}
      </div>
      {open && (
        <ul className="mt-2 divide-y border-t">
          {row.variants.map((v) => (
            <li
              key={v.id}
              className="flex cursor-pointer items-center justify-between gap-3 py-2"
              onClick={() => {
                p.onOpen(row.id);
              }}
            >
              <div className="min-w-0">
                <div>{[v.color, v.size].filter((x) => x !== "").join(" · ")}</div>
                <div className="text-xs break-all text-foreground-mid tabular-nums">{v.sku}</div>
                {v.status === "discontinued" && <div className="text-xs text-foreground-mid">Ngừng bán</div>}
              </div>
              <div className="shrink-0 text-right">
                <Money value={v.price} />
                {v.stock !== undefined && <Available value={v.stock.available} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
