// Mảnh vẽ của nhập, xuất: danh sách phiếu, tab Sản phẩm xuất nhập kho và tab XNK của chi tiết sản phẩm dùng chung.
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "cn";
import { Money, formatCount, formatDateTime } from "./khung";
import { MOVE_SOURCE_TEXT, listPrice, moveNote, signedQuantity, variantLabel, type MoveLine } from "./moveLine";

/** Nhập, xuất phân biệt bằng chữ và mũi tên, không chỉ bằng màu. */
export function Direction({ row }: { row: Pick<MoveLine, "direction"> }) {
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

/** Link mở đơn đã sinh ra phiếu; thiếu quyền xem đơn thì chỉ là chữ. */
export function OrderLink({ row, canOrder }: { row: { orderCode?: string; orderId?: string }; canOrder: boolean }) {
  if (row.orderCode === undefined) return null;
  const text = `Đơn ${row.orderCode}`;
  if (!canOrder || row.orderId === undefined) return <div className="text-xs tabular-nums">{text}</div>;
  return (
    <Link
      to={`/don?ky=all&don=${encodeURIComponent(row.orderId)}`}
      className="block text-xs text-primary-strong tabular-nums hover:underline"
    >
      {text}
    </Link>
  );
}

export function LineQuantity({ line }: { line: Pick<MoveLine, "direction" | "quantity"> }) {
  const n = signedQuantity(line);
  return (
    <span className={cn("font-semibold tabular-nums", n < 0 ? "text-destructive" : "text-st-green-fg")}>
      {n < 0 ? "−" : "+"}
      {formatCount(Math.abs(n))}
    </span>
  );
}

export const LinePrice = ({ value }: { value: number | undefined }) =>
  value === undefined ? <span className="text-foreground-mid">—</span> : <Money value={value} />;

export const lineIdClass =
  "block max-w-full text-left font-semibold break-all text-primary-strong tabular-nums hover:underline";

/** Thẻ điện thoại của một lần nhập, xuất. `id`: nút hay link mở phiếu. */
export function MoveLineCard({ line, id, canOrder }: { line: MoveLine; id: ReactNode; canOrder: boolean }) {
  const people = [line.createdByName, line.customerName].filter(Boolean).join(" · ");
  return (
    <li className="p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {id}
          <div className="text-xs text-foreground-mid tabular-nums">
            {formatDateTime(line.at)} · {line.warehouseName}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <LineQuantity line={line} />
          <div>
            <LinePrice value={line.total} />
          </div>
        </div>
      </div>
      <div className="mt-1">
        <Direction row={line} /> · {MOVE_SOURCE_TEXT[line.source]}
        <OrderLink row={line} canOrder={canOrder} />
      </div>
      <div className="line-clamp-3 [overflow-wrap:anywhere]">
        {line.productName} · {variantLabel(line)}
      </div>
      <div className="text-xs [overflow-wrap:anywhere] text-foreground-mid tabular-nums">
        {line.sku}
        {line.unitPrice !== undefined && (
          <>
            {" · Giá "}
            <LinePrice value={listPrice(line)} />
          </>
        )}
        {line.discount !== undefined && line.discount > 0 && (
          <>
            {" · Giảm "}
            <LinePrice value={line.discount} />
          </>
        )}
      </div>
      {people !== "" && <div className="truncate text-xs text-foreground-mid">{people}</div>}
      {moveNote(line) !== "" && (
        <div className="line-clamp-2 text-xs text-foreground-mid [overflow-wrap:anywhere]">{moveNote(line)}</div>
      )}
    </li>
  );
}
