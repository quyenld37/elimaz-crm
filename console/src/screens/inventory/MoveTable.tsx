// Các dòng của danh sách phiếu. Máy tính: bảng; điện thoại: mỗi phiếu một thẻ.
import { Eye, Pencil, Trash2 } from "lucide-react";
import type { MouseEvent } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import type { StockMove } from "../../api";
import {
  columnHeads,
  ColumnTable,
  type Columns,
  LockedSection,
  RowMenuTrigger,
  Money,
  formatCount,
  formatDateTime,
} from "../../shared/khung";
import { MOVE_SOURCE_TEXT, moveNote } from "../../shared/moveLine";
import { Direction, LinePrice, OrderLink } from "../../shared/moveLineParts";
import { moveActions, type MoveRights } from "./moveActions";
import type { MoveColumnId } from "./moveColumns";

export interface RowProps {
  canOrder: boolean;
  rights: MoveRights;
  /** Mở một phiếu: bấm dòng hay ID. */
  /** Thiếu quyền xem chi tiết thì không truyền: ID là chữ, dòng không bấm được. */
  onOpen?: ((key: string) => void) | undefined;
  onEdit: (key: string) => void;
  onDelete: (key: string) => void;
}

/** Bấm chỗ trống của dòng thì mở phiếu; nút, liên kết, menu thì không. */
function opens(e: MouseEvent<HTMLElement>): boolean {
  const t = e.target;
  return t instanceof Element && e.currentTarget.contains(t) && t.closest("button, a, [data-no-open]") === null;
}

const orderHref = (orderId: string) => `/don?ky=all&don=${encodeURIComponent(orderId)}`;

export function Units({ row }: { row: StockMove }) {
  return (
    <span
      className={cn("font-semibold tabular-nums", row.direction === "in" ? "text-st-green-fg" : "text-destructive")}
    >
      {row.direction === "in" ? "+" : "−"}
      {formatCount(row.units)}
    </span>
  );
}

const Total = ({ row }: { row: StockMove }) =>
  row.total === undefined ? <span className="text-foreground-mid">—</span> : <Money value={row.total} />;

function CodeButton({ row, onOpen }: { row: StockMove; onOpen: RowProps["onOpen"] }) {
  if (onOpen === undefined) return <div className="font-semibold break-all tabular-nums">{row.code}</div>;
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

function RowMenu({ row, rights, canOrder, onOpen, onEdit, onDelete }: RowProps & { row: StockMove }) {
  const actions = moveActions(row, rights);
  return (
    <DropdownMenu>
      <RowMenuTrigger code={row.code} />
      <DropdownMenuContent align="end" className="w-60">
        {actions.includes("view") && (
          <DropdownMenuItem
            onSelect={() => {
              onOpen?.(row.key);
            }}
          >
            <Eye /> Xem phiếu
          </DropdownMenuItem>
        )}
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
        <LockedSection items={["In phiếu", "In mã vạch", "In IMEI", "Xuất Excel Bartender"]} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Cell({ id, row, c, ...p }: RowProps & { id: MoveColumnId; row: StockMove; c: Columns<MoveColumnId> }) {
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
    case "discount":
      return <LinePrice value={row.discount} />;
    case "by":
      return <div className="line-clamp-2 wrap-anywhere">{row.createdByName ?? "—"}</div>;
    case "customer":
      return <div className="truncate">{row.customerName ?? "—"}</div>;
    case "note":
      return (
        <>
          <div className="line-clamp-2 [overflow-wrap:anywhere]">{moveNote(row)}</div>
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
  discount: "text-right",
  by: "pl-4",
};

export function DesktopTable({
  rows,
  columns: c,
  measure,
  ...p
}: RowProps & {
  rows: readonly StockMove[];
  columns: Columns<MoveColumnId>;
  measure: Columns<MoveColumnId>["measure"];
}) {
  return (
    <ColumnTable
      measure={measure}
      width={c.total}
      head={columnHeads(c.shown, ALIGN, (col) =>
        col.id === "menu" ? <span className="sr-only">{col.label}</span> : col.label,
      )}
    >
      <TableBody className="bg-card">
        {rows.map((row) => (
          <TableRow
            key={row.key}
            className={cn(
              p.onOpen !== undefined && "cursor-pointer",
              "border-0 bg-inherit transition-none hover:bg-muted has-aria-expanded:bg-inherit",
            )}
            onClick={(e) => {
              if (opens(e)) p.onOpen?.(row.key);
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
    </ColumnTable>
  );
}

export function PhoneCard({ row, ...p }: RowProps & { row: StockMove }) {
  return (
    <li
      className={cn("p-3", p.onOpen !== undefined && "cursor-pointer")}
      onClick={(e) => {
        if (opens(e)) p.onOpen?.(row.key);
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
      {moveNote(row) !== "" && (
        <div className="line-clamp-2 text-xs text-foreground-mid [overflow-wrap:anywhere]">{moveNote(row)}</div>
      )}
    </li>
  );
}
