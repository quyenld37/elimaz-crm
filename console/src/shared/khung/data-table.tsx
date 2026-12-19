// Bảng danh sách cấp màn dùng chung (Task 716): Table của shadcn (không TanStack Table: máy chủ đã phân trang, lọc,
// sắp), độ rộng cột cố định, cột tên co giãn, chữ một dòng cắt "…" (OneLine), chọn nhiều dòng, đủ trạng thái (đang tải,
// trống, lỗi, 403) và thanh phân trang luôn hiện. Màn hẹp: ẩn cột phụ (`hideBelow`) hoặc, với bảng nhiều cột, cuộn ngang
// bên trong với cột quan trọng ghim hai mép (`pin`; chủ shop chọn 18/12). Dưới 1024px: thẻ (`card`) thay bảng.
import { useContext, type ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { ActiveRow, RowOpen, useIsNarrow } from "./list-detail";
import { Pager, type PagerProps } from "./pager";
import { EmptyBlock, ErrorBlock, ForbiddenBlock, LoadingLines } from "./states";

export interface Column<T> {
  key: string;
  header: ReactNode;
  /** Độ rộng cố định (lớp Tailwind, vd. "w-32"). Bỏ trống: cột co giãn (thường là cột tên). */
  width?: string;
  align?: "right";
  /** Ẩn cột khi màn hẹp hơn mốc (cột phụ như Kênh, Thời gian): "xl" = dưới 1280px. */
  hideBelow?: "xl";
  /** Ghim cột khi bảng cuộn ngang (bảng nhiều cột, mọi cột có `width`): "left" chỉ cho cột đầu (dính ngay sau ô chọn),
   * "right" chỉ cho cột cuối (vd. ⋯). */
  pin?: "left" | "right";
  /** Lớp thêm cho ô (vd. "font-mono text-primary" cho cột mã, "text-muted-foreground" cho cột phụ). */
  className?: string;
  cell: (r: T) => ReactNode;
}

// Ô ghim cần nền đặc (chữ cột khác cuộn bên dưới): nền trang + lớp màu của hàng (rê chuột, chọn, đang mở) vẽ chồng.
const PIN_HEAD = "sticky z-[1] bg-secondary";
const PIN_CELL =
  "sticky z-[1] bg-card [tr:hover>&]:bg-linear-to-r [tr:hover>&]:from-muted/50 [tr:hover>&]:to-muted/50 [tr[data-state=selected]>&]:bg-muted [tr[data-active]>&]:bg-primary-soft";

function pinClass<T>(c: Column<T>, withCheck: boolean): string | false {
  if (c.pin === "left") return cn(withCheck ? "left-10" : "left-0", "shadow-[inset_-1px_0_0_var(--border)]");
  if (c.pin === "right") return "right-0 shadow-[inset_1px_0_0_var(--border)]";
  return false;
}

export type TableState = "ready" | "loading" | "error" | "forbidden";

export interface Selection {
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
}

export interface DataTableProps<T> {
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowId: (r: T) => string;
  /** Tên một dòng: "đơn" (câu trống, lỗi, phân trang). */
  noun: string;
  state?: TableState;
  selection?: Selection;
  /** Thẻ của một dòng trên điện thoại; `check` là ô chọn (đặt ở góc trên trái của thẻ), null khi bảng không cho chọn. */
  card?: (r: T, check: ReactNode) => ReactNode;
  pager: Omit<PagerProps, "noun" | "rowsOnPage">;
  empty?: { title: string; text?: string; action?: ReactNode };
  onRetry?: () => void;
  requestId?: string;
  /** Chữ "Chọn đơn DH…" cho ô chọn của một dòng. */
  rowLabel?: (r: T) => string;
  /** Dòng vừa đổi ở chỗ khác (đọc lại tự động): tô nền vàng nhạt một lúc để người xem thấy. */
  flash?: ReadonlySet<string>;
}

export function DataTable<T>(p: DataTableProps<T>) {
  const { columns, rows, rowId, noun, state = "ready", selection } = p;
  const phone = useIsNarrow();
  const active = useContext(ActiveRow);
  const ids = rows.map(rowId);
  const selectedHere = selection === undefined ? 0 : ids.filter((id) => selection.selected.has(id)).length;
  const toggle = (id: string) => {
    if (selection === undefined) return;
    const n = new Set(selection.selected);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    selection.onChange(n);
  };
  const toggleAll = () => {
    if (selection === undefined) return;
    const n = new Set(selection.selected);
    if (selectedHere === ids.length) for (const id of ids) n.delete(id);
    else for (const id of ids) n.add(id);
    selection.onChange(n);
  };

  const block =
    state === "loading" ? (
      <LoadingLines />
    ) : state === "error" ? (
      <ErrorBlock what={`danh sách ${noun}`} requestId={p.requestId} onRetry={p.onRetry} />
    ) : state === "forbidden" ? (
      <ForbiddenBlock what={`danh sách ${noun}`} />
    ) : rows.length === 0 ? (
      <EmptyBlock title={p.empty?.title ?? `Chưa có ${noun} nào`} text={p.empty?.text} action={p.empty?.action} />
    ) : null;

  // Đang tải trang hay nhóm khác, dòng trên màn là bản cũ: làm mờ và khóa (không bấm, không chọn) tới khi bản mới về.
  const stale = state === "ready" && p.pager.busy === true;
  const pager = (
    <Pager
      {...p.pager}
      noun={noun}
      rowsOnPage={state === "ready" ? rows.length : 0}
      hasNext={state === "ready" && p.pager.hasNext}
      busy={state === "loading" || p.pager.busy}
      // Lỗi, không quyền: không có số để đếm, không ghi "0 dòng" như danh sách rỗng.
      failed={state === "error" || state === "forbidden"}
    />
  );

  if (phone) {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        {block ?? (
          <ul className={cn("flex flex-col gap-2", stale && "opacity-50")} inert={stale} aria-busy={stale}>
            {rows.map((r) => {
              const id = rowId(r);
              const check =
                selection === undefined ? null : (
                  <Checkbox
                    checked={selection.selected.has(id)}
                    aria-label={p.rowLabel?.(r) ?? `Chọn ${id}`}
                    onCheckedChange={() => {
                      toggle(id);
                    }}
                  />
                );
              return (
                <RowOpen key={id} id={id}>
                  <li className="min-w-0">{p.card?.(r, check)}</li>
                </RowOpen>
              );
            })}
          </ul>
        )}
        {pager}
      </div>
    );
  }

  return (
    <div data-slot="data-table" className="flex min-h-0 min-w-0 flex-col gap-3 lg:shrink!">
      {/* Bảng cuộn bên trong (cả ngang khi chật), đầu cột dính; thanh phân trang luôn ngay dưới. */}
      <div
        className={cn(
          "min-h-0 min-w-0 overflow-auto border-y bg-card [&>[data-slot=table-container]]:overflow-visible",
          stale && "opacity-50",
        )}
        inert={stale}
        aria-busy={stale}
      >
        <Table className="table-fixed">
          <TableHeader className="sticky top-0 z-10 bg-card">
            {/* Đầu bảng thấp hơn dòng, nền xám trên thân bảng trắng, chữ nhỏ xám: nhìn là biết tên cột (chủ shop 18/12). */}
            <TableRow className="h-9 bg-secondary hover:bg-transparent *:text-small *:text-muted-foreground">
              {selection !== undefined && (
                <TableHead className={cn("w-10 pl-3", columns[0]?.pin === "left" && cn(PIN_HEAD, "left-0"))}>
                  <Checkbox
                    aria-label="Chọn cả trang này"
                    disabled={state !== "ready" || rows.length === 0}
                    checked={
                      selectedHere === 0
                        ? false
                        : selectedHere === ids.length && ids.length > 0
                          ? true
                          : "indeterminate"
                    }
                    onCheckedChange={toggleAll}
                  />
                </TableHead>
              )}
              {columns.map((c) => (
                <TableHead
                  key={c.key}
                  className={cn(
                    c.width,
                    c.align === "right" && "text-right",
                    c.hideBelow === "xl" && "max-xl:hidden",
                    c.pin !== undefined && cn(PIN_HEAD, pinClass(c, selection !== undefined)),
                  )}
                >
                  {c.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          {block === null && (
            <TableBody>
              {rows.map((r) => {
                const id = rowId(r);
                const on = selection?.selected.has(id) ?? false;
                return (
                  <RowOpen key={id} id={id}>
                    <TableRow
                      data-state={on ? "selected" : undefined}
                      data-active={active === id ? "" : undefined}
                      data-flash={p.flash?.has(id) === true ? "" : undefined}
                      className={cn(
                        "h-row transition-colors",
                        p.flash?.has(id) === true && "bg-st-amber-bg",
                        active === id && "bg-primary-soft",
                      )}
                    >
                      {selection !== undefined && (
                        <TableCell className={cn("py-0 pl-3", columns[0]?.pin === "left" && cn(PIN_CELL, "left-0"))}>
                          <Checkbox
                            checked={on}
                            aria-label={p.rowLabel?.(r) ?? `Chọn ${id}`}
                            onCheckedChange={() => {
                              toggle(id);
                            }}
                          />
                        </TableCell>
                      )}
                      {columns.map((c) => (
                        <TableCell
                          key={c.key}
                          className={cn(
                            "min-w-0 py-0",
                            c.align === "right" && "text-right",
                            c.hideBelow === "xl" && "max-xl:hidden",
                            c.pin !== undefined && cn(PIN_CELL, pinClass(c, selection !== undefined)),
                            c.className,
                          )}
                        >
                          {c.cell(r)}
                        </TableCell>
                      ))}
                    </TableRow>
                  </RowOpen>
                );
              })}
            </TableBody>
          )}
        </Table>
        {block}
      </div>
      {pager}
    </div>
  );
}
