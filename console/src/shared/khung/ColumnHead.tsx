// Bảng dùng useColumns và ô đầu cột của nó: bề rộng, ghim và chữ như nhau ở mọi bảng.
import type { ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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

/** Hàng ô đầu cột của bảng. `wrap`: chữ đầu cột được xuống dòng. `label`: chữ khác với tên cột (vd. cột menu chỉ đọc). */
export function columnHeads<Id extends string>(
  shown: readonly ShownColumn<Id>[],
  align: Partial<Record<Id, string>>,
  label: (col: ShownColumn<Id>) => ReactNode = (col) => col.label,
  wrap = true,
) {
  return shown.map((col) => (
    <ColumnHead key={col.id} col={col} align={cn(wrap && "whitespace-normal", align[col.id])}>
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

/** Thân bảng mỗi dòng dữ liệu một dòng; `align`: căn chữ, lề riêng của cột. */
export function ColumnRows<Id extends string, Row extends { id: string }>({
  rows,
  shown,
  align = {},
  cell,
  onRow,
}: {
  rows: readonly Row[];
  shown: readonly ShownColumn<Id>[];
  align?: Partial<Record<Id, string>>;
  cell: (id: Id, row: Row, index: number) => ReactNode;
  /** Bấm cả dòng để mở; trong dòng vẫn cần một nút để mở bằng bàn phím. */
  onRow?: (row: Row) => void;
}) {
  return (
    <TableBody>
      {rows.map((row, i) => (
        <TableRow
          key={row.id}
          className={cn("border-0 bg-card", onRow !== undefined && "cursor-pointer")}
          onClick={
            onRow === undefined
              ? undefined
              : () => {
                  onRow(row);
                }
          }
        >
          {shown.map((col) => (
            <TableCell
              key={col.id}
              style={col.style}
              className={cn("border-b py-2 align-middle whitespace-normal", align[col.id], col.className)}
            >
              {cell(col.id, row, i)}
            </TableCell>
          ))}
        </TableRow>
      ))}
    </TableBody>
  );
}

/** Ô tích ở đầu cột "Chọn": `picked` trong `total` dòng của trang đã tích. */
export function PickAll({
  picked,
  total,
  onPickAll,
}: {
  picked: number;
  total: number;
  onPickAll: (on: boolean) => void;
}) {
  return (
    <Checkbox
      aria-label="Chọn cả trang"
      checked={picked === total ? true : picked > 0 ? "indeterminate" : false}
      onCheckedChange={(v) => {
        onPickAll(v === true);
      }}
    />
  );
}
