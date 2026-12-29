// Mảnh của màn danh sách: hàng tab có số đếm, thân danh sách (tải, lỗi, rỗng, các dòng), bảng nhiều cột có menu trong dòng.
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import { ColumnHead, ColumnTable } from "./ColumnHead";
import { ListPending } from "./blocks";
import { formatCount } from "./format";
import type { Columns } from "./useColumns";
import { useTabInView } from "./useTabInView";

/** Hàng tab đầu danh sách. `counts` undefined: số đếm chưa về. */
export function ListTabs<K extends string>({
  label,
  tabs,
  value,
  counts,
  onChange,
}: {
  label: string;
  tabs: readonly { key: K; text: string }[];
  value: K;
  counts: Readonly<Record<K, number>> | undefined;
  onChange: (tab: string) => void;
}) {
  const bar = useTabInView(value, counts !== undefined);
  return (
    <Tabs value={value} onValueChange={onChange}>
      <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
        <TabsList
          ref={bar}
          variant="line"
          aria-label={label}
          className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
        >
          {tabs.map((t) => (
            <TabsTrigger
              key={t.key}
              value={t.key}
              className="flex-none gap-1.5 px-3 group-data-horizontal/tabs:after:bottom-[-2px] after:bg-primary data-active:text-primary-strong"
            >
              {t.text}
              {counts !== undefined && (
                <span className="text-xs text-muted-foreground tabular-nums">{formatCount(counts[t.key])}</span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
    </Tabs>
  );
}

/** Thân cuộn của danh sách đọc bằng useQuery. `empty` khác null: danh sách rỗng. `at` đổi (bộ lọc, trang) thì về đầu. */
export function ListBody({
  list,
  what,
  at,
  empty,
  children,
}: {
  list: { data: unknown; isPlaceholderData: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  what: string;
  at: string;
  empty: ReactNode;
  children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [at]);
  return (
    <div ref={scroller} className="min-h-0 flex-1 md:overflow-auto [&_[data-slot=table-container]]:overflow-visible">
      {list.data === undefined ? (
        <ListPending list={list} what={what} />
      ) : (
        (empty ?? (
          <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
            {children}
          </div>
        ))
      )}
    </div>
  );
}

/** Phần màn danh sách truyền vào bảng của menuTable. */
interface MenuTableRows<Id extends string, Row> {
  rows: readonly Row[];
  columns: Columns<Id>;
  /** `columns.measure`, tách riêng như ColumnTable. */
  measure: Columns<Id>["measure"];
  phone: boolean;
}

/** Bảng nhiều cột, bấm dòng là mở; trong ô có liên kết và menu của riêng dòng. Điện thoại: mỗi dòng một thẻ `item`. */
function MenuTable<Id extends string, Row extends { id: string }>({
  rows,
  columns: c,
  measure,
  phone,
  align,
  cell,
  item,
  onOpen,
}: MenuTableRows<Id, Row> & {
  align: (id: Id) => string;
  cell: (id: Id, row: Row) => ReactNode;
  /** Một <li>. */
  item: (row: Row) => ReactNode;
  onOpen: (row: Row) => void;
}) {
  if (phone) {
    return (
      <ul className="divide-y divide-input">
        {rows.map((row) => (
          <Fragment key={row.id}>{item(row)}</Fragment>
        ))}
      </ul>
    );
  }
  return (
    <ColumnTable
      measure={measure}
      width={c.total}
      head={c.shown.map((s, i) => (
        <ColumnHead
          key={s.id}
          col={s}
          align={cn("h-auto py-2 leading-4 whitespace-normal", i === 0 && "pl-4", align(s.id))}
        >
          {s.label}
        </ColumnHead>
      ))}
    >
      <TableBody>
        {rows.map((row) => (
          <TableRow
            key={row.id}
            className="cursor-pointer border-0 bg-card transition-none hover:bg-muted has-aria-expanded:bg-muted"
            onClick={(e) => {
              // Bấm trong menu hay hộp nổi cũng bong bóng tới đây qua cây React: chỉ nhận cú bấm nằm trong dòng.
              if (e.target instanceof Element && e.currentTarget.contains(e.target)) onOpen(row);
            }}
          >
            {c.shown.map((s, i) => (
              <TableCell
                key={s.id}
                style={s.style}
                className={cn(
                  "border-b border-input py-2.5 whitespace-normal tabular-nums",
                  i === 0 && "pl-4",
                  align(s.id),
                  s.className,
                )}
              >
                {cell(s.id, row)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </ColumnTable>
  );
}

/** Tạo bảng của một màn từ cách vẽ ô (`cell`), thẻ điện thoại (`item`); `row` là phần chung của mọi dòng (mở, quyền, menu). */
export function menuTable<Id extends string, Row extends { id: string }, R extends { open: (row: Row) => void }>(of: {
  align: (id: Id) => string;
  cell: (id: Id, row: Row, common: R) => ReactNode;
  item: (row: Row, common: R) => ReactNode;
}) {
  return function Rows({ row, ...table }: MenuTableRows<Id, Row> & { row: R }) {
    return (
      <MenuTable
        {...table}
        align={of.align}
        cell={(id, r) => of.cell(id, r, row)}
        item={(r) => of.item(r, row)}
        onOpen={row.open}
      />
    );
  };
}
