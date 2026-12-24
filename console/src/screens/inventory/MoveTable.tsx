// Các dòng của danh sách phiếu. Máy tính: bảng; điện thoại: mỗi phiếu một thẻ.
import { ArrowDownToLine, ArrowUpFromLine, Ellipsis, Eye, Pencil, Trash2 } from "lucide-react";
import type { MouseEvent } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { type Columns, LockedItem, Money, TEXT_LATER, formatCount, formatDateTime } from "../../shared/khung";
import { MOVE_SOURCE_TEXT } from "../../shared/moveLine";
import { moveActions } from "./moveActions";
import type { MoveColumnId } from "./moveColumns";
import type { MoveRow } from "./pendingApi";

export interface RowProps {
  canOrder: boolean;
  canPost: boolean;
  /** Mở một phiếu: bấm dòng hay ID. */
  onOpen: (key: string) => void;
  onEdit: (key: string) => void;
  onDelete: (key: string) => void;
}

/** Bấm chỗ trống của dòng thì mở phiếu; nút, liên kết, menu thì không. */
function opens(e: MouseEvent<HTMLElement>): boolean {
  const t = e.target;
  return t instanceof Element && e.currentTarget.contains(t) && t.closest("button, a, [data-no-open]") === null;
}

const orderHref = (orderId: string) => `/don?ky=all&don=${encodeURIComponent(orderId)}`;

/** Nhập, xuất phân biệt bằng chữ và mũi tên; số kèm dấu ở cột SL. */
export function Direction({ row }: { row: MoveRow }) {
  const Arrow = row.direction === "in" ? ArrowDownToLine : ArrowUpFromLine;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 font-semibold",
        row.direction === "in" ? "text-st-green-fg" : "text-destructive",
      )}
    >
      <Arrow aria-hidden className="size-4" />
      {row.direction === "in" ? "Nhập" : "Xuất"}
    </span>
  );
}

export function Units({ row }: { row: MoveRow }) {
  return (
    <span
      className={cn("font-semibold tabular-nums", row.direction === "in" ? "text-st-green-fg" : "text-destructive")}
    >
      {row.direction === "in" ? "+" : "−"}
      {formatCount(row.units)}
    </span>
  );
}

const Total = ({ row }: { row: MoveRow }) =>
  row.total === undefined ? <span className="text-foreground-mid">—</span> : <Money value={row.total} />;

export function OrderLink({ row, canOrder }: { row: MoveRow; canOrder: boolean }) {
  if (row.orderCode === undefined) return null;
  const text = `Đơn ${row.orderCode}`;
  if (!canOrder || row.orderId === undefined) return <div className="text-xs tabular-nums">{text}</div>;
  return (
    <Link to={orderHref(row.orderId)} className="block text-xs text-primary-strong tabular-nums hover:underline">
      {text}
    </Link>
  );
}

function CodeButton({ row, onOpen }: { row: MoveRow; onOpen: (key: string) => void }) {
  return (
    <Button
      variant="link"
      className="h-auto max-w-full shrink justify-start p-0 text-left font-semibold break-all whitespace-normal text-primary-strong tabular-nums"
      onClick={() => {
        onOpen(row.key);
      }}
    >
      {row.code}
    </Button>
  );
}

function RowMenu({ row, canPost, canOrder, onOpen, onEdit, onDelete }: RowProps & { row: MoveRow }) {
  const actions = moveActions(row, { post: canPost });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="max-md:size-9" aria-label={`Thao tác với ${row.code}`}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem
          onSelect={() => {
            onOpen(row.key);
          }}
        >
          <Eye /> Xem phiếu
        </DropdownMenuItem>
        {actions.includes("edit") && (
          <DropdownMenuItem
            onSelect={() => {
              onEdit(row.key);
            }}
          >
            <Pencil /> Sửa phiếu
          </DropdownMenuItem>
        )}
        {actions.includes("delete") && (
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              onDelete(row.key);
            }}
          >
            <Trash2 /> Xóa phiếu
          </DropdownMenuItem>
        )}
        {actions.includes("openOrder") && canOrder && row.orderId !== undefined && (
          <DropdownMenuItem asChild>
            <Link to={orderHref(row.orderId)}>Mở đơn</Link>
          </DropdownMenuItem>
        )}
        <LockedItem text="In phiếu" />
        <LockedItem text="In mã vạch" />
        <LockedItem text="In IMEI" />
        <LockedItem text="Xuất Excel Bartender" />
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Cell({ id, row, c, ...p }: RowProps & { id: MoveColumnId; row: MoveRow; c: Columns<MoveColumnId> }) {
  switch (id) {
    case "id":
      return (
        <>
          <CodeButton row={row} onOpen={p.onOpen} />
          <div className="text-xs text-foreground-mid tabular-nums">{formatDateTime(row.at)}</div>
        </>
      );
    case "warehouse":
      return row.warehouseName;
    case "kind":
      return (
        <>
          <Direction row={row} />
          <div>{MOVE_SOURCE_TEXT[row.source]}</div>
          {c.folded("warehouse") && <div className="text-xs text-foreground-mid">{row.warehouseName}</div>}
          <OrderLink row={row} canOrder={p.canOrder} />
        </>
      );
    case "skus":
      return <span className="tabular-nums">{formatCount(row.skus)}</span>;
    case "units":
      return <Units row={row} />;
    case "total":
      return <Total row={row} />;
    case "by":
      return row.createdByName ?? "—";
    case "customer":
      return <div className="truncate">{row.customerName ?? "—"}</div>;
    case "note":
      return (
        <>
          <div className="line-clamp-2 [overflow-wrap:anywhere]">{row.note}</div>
          {c.folded("customer") && row.customerName !== undefined && (
            <div className="truncate text-xs text-foreground-mid">Khách {row.customerName}</div>
          )}
        </>
      );
    case "menu":
      return <RowMenu row={row} {...p} />;
  }
}

const ALIGN: Partial<Record<MoveColumnId, string>> = {
  id: "pl-4",
  skus: "text-right",
  units: "text-right",
  total: "text-right",
  by: "pl-4",
};

export function DesktopTable({
  rows,
  columns: c,
  measure,
  ...p
}: RowProps & {
  rows: readonly MoveRow[];
  columns: Columns<MoveColumnId>;
  measure: Columns<MoveColumnId>["measure"];
}) {
  return (
    <div ref={measure}>
      <Table className="table-fixed border-separate border-spacing-0" style={{ minWidth: c.total }}>
        <TableHeader className="sticky top-0 z-10 bg-muted">
          <TableRow className="bg-inherit hover:bg-inherit">
            {c.shown.map((col) => (
              <TableHead
                key={col.id}
                style={{ ...col.style, width: col.width }}
                className={cn(
                  "border-b text-small font-semibold whitespace-normal text-foreground-mid",
                  ALIGN[col.id],
                  col.className,
                )}
              >
                {col.id === "menu" ? <span className="sr-only">{col.label}</span> : col.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody className="bg-card">
          {rows.map((row) => (
            <TableRow
              key={row.key}
              className="cursor-pointer border-0 bg-inherit transition-none hover:bg-muted has-aria-expanded:bg-inherit"
              onClick={(e) => {
                if (opens(e)) p.onOpen(row.key);
              }}
            >
              {c.shown.map((col) => (
                <TableCell
                  key={col.id}
                  style={col.style}
                  data-no-open={col.id === "menu" ? true : undefined}
                  className={cn("border-b py-2.5 align-middle whitespace-normal", ALIGN[col.id], col.className)}
                >
                  <Cell id={col.id} row={row} c={c} {...p} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function PhoneCard({ row, ...p }: RowProps & { row: MoveRow }) {
  return (
    <li
      className="cursor-pointer p-3"
      onClick={(e) => {
        if (opens(e)) p.onOpen(row.key);
      }}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <CodeButton row={row} onOpen={p.onOpen} />
          <div className="text-xs text-foreground-mid tabular-nums">
            {formatDateTime(row.at)} · {row.warehouseName}
          </div>
        </div>
        <div data-no-open>
          <RowMenu row={row} {...p} />
        </div>
      </div>
      <div className="mt-1 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Direction row={row} /> · {MOVE_SOURCE_TEXT[row.source]}
          <OrderLink row={row} canOrder={p.canOrder} />
        </div>
        <div className="shrink-0 text-right">
          <Units row={row} />
          <div className="text-xs text-foreground-mid tabular-nums">{formatCount(row.skus)} SP</div>
          <Total row={row} />
        </div>
      </div>
      {(row.createdByName !== undefined || row.customerName !== undefined) && (
        <div className="truncate text-xs text-foreground-mid">
          {[row.createdByName, row.customerName].filter(Boolean).join(" · ")}
        </div>
      )}
      {row.note !== "" && (
        <div className="line-clamp-2 text-xs text-foreground-mid [overflow-wrap:anywhere]">{row.note}</div>
      )}
    </li>
  );
}
