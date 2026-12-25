// Bảng dùng useColumns và ô đầu cột của nó: bề rộng, ghim và chữ như nhau ở mọi bảng.
import type { ReactNode } from "react";
import { Table, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import type { Columns, ShownColumn } from "./useColumns";

export function ColumnHead({
  col,
  align,
  children,
}: {
  col: ShownColumn<string>;
  /** Căn chữ, lề riêng của cột. */
  align?: string | undefined;
  children: ReactNode;
}) {
  return (
    <TableHead
      style={{ ...col.style, width: col.width }}
      className={cn("border-b text-small font-semibold text-foreground-mid", align, col.className)}
    >
      {children}
    </TableHead>
  );
}

/** Hàng ô đầu cột của bảng cho chữ đầu cột xuống dòng. `label`: chữ khác với tên cột (vd. cột menu chỉ đọc). */
export function columnHeads<Id extends string>(
  shown: readonly ShownColumn<Id>[],
  align: Partial<Record<Id, string>>,
  label: (col: ShownColumn<Id>) => ReactNode = (col) => col.label,
) {
  return shown.map((col) => (
    <ColumnHead key={col.id} col={col} align={cn("whitespace-normal", align[col.id])}>
      {label(col)}
    </ColumnHead>
  ));
}

/** `head`: các ColumnHead; `children`: TableBody. */
export function ColumnTable({
  measure,
  width,
  head,
  children,
}: {
  /** Tách khỏi `columns` để eslint (react-hooks/refs) không coi cả object là ref. */
  measure: Columns<string>["measure"];
  /** `columns.total` */
  width: number;
  head: ReactNode;
  children: ReactNode;
}) {
  return (
    <div ref={measure}>
      {/* Kẻ nằm ở từng ô (border-separate): kẻ của dòng không đi theo cột ghim khi cuộn. */}
      <Table className="table-fixed border-separate border-spacing-0" style={{ minWidth: width }}>
        <TableHeader className="sticky top-0 z-10 bg-muted">
          <TableRow className="bg-inherit hover:bg-inherit">{head}</TableRow>
        </TableHeader>
        {children}
      </Table>
    </div>
  );
}
