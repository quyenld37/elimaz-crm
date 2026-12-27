// Dòng danh sách bấm cả dòng là mở: bảng trên máy tính, thẻ trên điện thoại.
import type { MouseEvent, ReactNode } from "react";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { ColumnTable, columnHeads } from "./ColumnHead";
import type { Columns } from "./useColumns";

/** Bấm chỗ trống của dòng là mở; nút, liên kết và menu (vẽ ngoài dòng) làm việc của chúng. */
function openRow(e: MouseEvent<HTMLElement>, open: () => void) {
  const t = e.target;
  if (t instanceof Element && e.currentTarget.contains(t) && t.closest("a, button") === null) open();
}

/** Bảng nhiều cột. `onOpen` undefined: người xem không được mở; trong dòng vẫn cần một nút để mở bằng bàn phím. */
export function OpenTable<Id extends string, Row extends { id: string }>({
  rows,
  columns,
  measure,
  align,
  head,
  cell,
  onOpen,
}: {
  rows: readonly Row[];
  columns: Columns<Id>;
  /** `columns.measure`, tách riêng như ColumnTable. */
  measure: Columns<Id>["measure"];
  align: Partial<Record<Id, string>>;
  /** Chữ đầu cột khác tên cột (vd. cột menu chỉ đọc). */
  head?: Parameters<typeof columnHeads<Id>>[2];
  cell: (id: Id, row: Row) => ReactNode;
  onOpen: ((id: string) => void) | undefined;
}) {
  return (
    <ColumnTable measure={measure} width={columns.total} head={columnHeads(columns.shown, align, head, false)}>
      <TableBody>
        {rows.map((row) => (
          // Nền phải đặc: cột ghim lấy nền này để che phần cuộn bên dưới.
          <TableRow
            key={row.id}
            className={cn("border-0 bg-card transition-none hover:bg-muted", onOpen !== undefined && "cursor-pointer")}
            onClick={(e) => {
              openRow(e, () => onOpen?.(row.id));
            }}
          >
            {columns.shown.map((col) => (
              <TableCell
                key={col.id}
                style={col.style}
                className={cn("border-b py-3 align-middle whitespace-normal", align[col.id], col.className)}
              >
                {cell(col.id, row)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </ColumnTable>
  );
}

/** Thẻ một dòng trên điện thoại, đặt trong <ul>. */
export function OpenItem({
  id,
  onOpen,
  className,
  children,
}: {
  id: string;
  /** undefined: người xem không được mở. */
  onOpen: ((id: string) => void) | undefined;
  className?: string;
  children: ReactNode;
}) {
  return (
    <li
      className={cn("flex flex-col gap-2 p-3", className)}
      onClick={(e) => {
        openRow(e, () => onOpen?.(id));
      }}
    >
      {children}
    </li>
  );
}
