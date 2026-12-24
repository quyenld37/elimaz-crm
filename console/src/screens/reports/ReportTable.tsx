// Bảng chung của báo cáo: tiêu đề cột và các dòng Tổng, Trung bình, Tỷ lệ đứng yên khi cuộn dọc; cột ghim đứng yên
// khi cuộn ngang; nhóm cột; mở một dòng ra dòng con. Cuộn trong khung của nó, không cuộn cả trang.
import { Fragment, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useColumns, type ColumnSpec, type Columns } from "../../shared/khung";

export interface TableColumn<R, Id extends string = string> extends ColumnSpec<Id> {
  /** Chữ trên đầu cột khi khác `label` (label còn dùng trong bảng chọn cột, ví dụ "Đơn tạo: %"). */
  head?: string;
  /** Các cột liền nhau cùng `group` đứng dưới một tiêu đề nhóm. */
  group?: string;
  align?: "right";
  cell: (row: R) => ReactNode;
}

/** Dòng đứng yên đầu bảng; ô nào không khai thì để trống. */
export interface SummaryRow<Id extends string = string> {
  key: string;
  cells: Partial<Record<Id, ReactNode>>;
}

/**
 * useColumns cho bảng báo cáo: trên điện thoại 375 cột ghim vẫn đứng yên khi tổng bề rộng cột ghim tới 240px (phần giữa
 * chỉ cần đủ một cột số).
 */
export function useReportColumns<Id extends string>(key: string, specs: readonly ColumnSpec<Id>[]) {
  return useColumns(key, specs, [], 100);
}

/** Ô hai dòng: số chính và dòng phụ. */
export function TwoLine({ main, sub }: { main: ReactNode; sub: ReactNode }) {
  return (
    <span className="flex flex-col">
      <span>{main}</span>
      <span className="text-xs font-normal text-foreground-mid">{sub}</span>
    </span>
  );
}

/** Ô bấm được. */
export function CellLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="font-semibold text-primary-strong hover:underline">
      {children}
    </Link>
  );
}

const CELL = "border-b px-3 py-2 tabular-nums";

export function ReportTable<R, Id extends string>({
  c,
  specs,
  rows,
  rowKey,
  summary = [],
  subRows,
}: {
  /** Kết quả useReportColumns(khóa lưu, specs). */
  c: Columns<Id>;
  specs: readonly TableColumn<R, Id>[];
  rows: readonly R[];
  rowKey: (row: R) => string;
  summary?: readonly SummaryRow<Id>[];
  /** Dòng con của một dòng; rỗng thì dòng đó không mở được. */
  subRows?: (row: R) => readonly R[];
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const { measure, shown, total } = c;
  const cols = shown.flatMap((s) => {
    const spec = specs.find((x) => x.id === s.id);
    return spec === undefined ? [] : [{ ...s, spec }];
  });
  type Col = (typeof cols)[number];
  const align = (col: Col) => (col.spec.align === "right" ? "text-right" : "text-left");
  const toggle = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) next.add(key);
    setOpen(next);
  };

  // Gom các cột liền nhau cùng nhóm thành một ô tiêu đề.
  const runs: { group: string | undefined; cols: Col[] }[] = [];
  for (const col of cols) {
    const last = runs.at(-1);
    if (col.spec.group !== undefined && last?.group === col.spec.group) last.cols.push(col);
    else runs.push({ group: col.spec.group, cols: [col] });
  }
  const grouped = runs.some((r) => r.group !== undefined);

  const head = (col: Col, rowSpan?: number) => (
    <TableHead
      key={col.id}
      rowSpan={rowSpan}
      className={cn(
        CELL,
        "h-10 text-small font-semibold whitespace-normal text-foreground-mid",
        align(col),
        col.className,
      )}
      style={col.style}
    >
      {col.spec.head ?? col.label}
    </TableHead>
  );

  const line = (row: R, depth: number): ReactNode => {
    const key = rowKey(row);
    const kids = subRows?.(row) ?? [];
    const isOpen = open.has(key);
    return (
      <Fragment key={key}>
        <TableRow className="border-0 bg-card hover:bg-muted has-aria-expanded:bg-card">
          {cols.map((col, i) => (
            <TableCell
              key={col.id}
              className={cn(CELL, "whitespace-normal", align(col), col.className)}
              style={col.style}
            >
              {i === 0 && subRows !== undefined ? (
                <span className={cn("flex items-center gap-1", depth > 0 && "pl-6")}>
                  {kids.length > 0 ? (
                    <Button
                      variant="ghost"
                      className="-ml-2 h-auto min-h-9 gap-1 px-2 text-left font-semibold whitespace-normal"
                      aria-expanded={isOpen}
                      onClick={() => {
                        toggle(key);
                      }}
                    >
                      <ChevronRight className={cn("size-4 shrink-0", isOpen && "rotate-90")} aria-hidden />
                      {col.spec.cell(row)}
                    </Button>
                  ) : (
                    col.spec.cell(row)
                  )}
                </span>
              ) : (
                col.spec.cell(row)
              )}
            </TableCell>
          ))}
        </TableRow>
        {isOpen && kids.map((k) => line(k, depth + 1))}
      </Fragment>
    );
  };

  return (
    <Card className="min-w-0 gap-0 overflow-hidden py-0">
      <div ref={measure} className="max-h-[75svh] overflow-auto [&_[data-slot=table-container]]:overflow-visible">
        <Table className="table-fixed border-separate border-spacing-0" style={{ minWidth: total }}>
          <colgroup>
            {cols.map((col) => (
              <col key={col.id} style={{ width: col.width }} />
            ))}
          </colgroup>
          <TableHeader className="sticky top-0 z-10">
            <TableRow className="border-0 bg-muted hover:bg-muted">
              {runs.map((run) => {
                const [first] = run.cols;
                if (first === undefined) return null;
                if (run.group === undefined) return head(first, grouped ? 2 : 1);
                return (
                  <TableHead
                    key={first.id}
                    colSpan={run.cols.length}
                    className={cn(CELL, "h-10 text-center text-small font-semibold text-foreground-mid")}
                  >
                    {run.group}
                  </TableHead>
                );
              })}
            </TableRow>
            {grouped && (
              <TableRow className="border-0 bg-muted hover:bg-muted">
                {cols.filter((col) => col.spec.group !== undefined).map((col) => head(col))}
              </TableRow>
            )}
            {summary.map((row, i) => (
              <TableRow key={row.key} className="border-0 bg-card hover:bg-card">
                {cols.map((col) => (
                  <TableCell
                    key={col.id}
                    className={cn(
                      CELL,
                      "font-semibold whitespace-normal",
                      i === summary.length - 1 && "border-b-input",
                      align(col),
                      col.className,
                    )}
                    style={col.style}
                  >
                    {row.cells[col.id]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>{rows.map((row) => line(row, 0))}</TableBody>
        </Table>
      </div>
    </Card>
  );
}
