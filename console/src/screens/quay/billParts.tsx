// Mảnh chung của các danh sách bán tại quầy (Bán lẻ, Tìm hóa đơn, Trả hàng): bảng mỗi sản phẩm một dòng như Nhanh, ô sản
// phẩm, ô khách, bộ lọc và trang của danh sách.
import type { ReactNode } from "react";
import { keepPreviousData, queryOptions, useQuery } from "@tanstack/react-query";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import { getCurrentPosShift, getPosSale, type ListPosSalesData, type PosBill, type ProductCover } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import {
  Money,
  StatusBadge,
  Thumb,
  displayPhone,
  formatCount,
  formatMoney,
  thumbSrc,
  useCursors,
  useDebounced,
} from "../../shared/khung";

/** Chủ đề truy vấn: lệnh bán, trả hàng, kết ca xong thì làm mới theo các khóa này. */
export const POS_KEYS = { sales: "pos.sales", returns: "pos.returns", shifts: "pos.shifts" } as const;
/** Ca đang mở của quầy. */
export const SHIFT_KEY = queryKey("pos.shift");
export const shiftQuery = queryOptions({ queryKey: SHIFT_KEY, queryFn: () => unwrap(getCurrentPosShift()) });
/** Một hóa đơn đã lưu. */
export const billQuery = (id: string) =>
  queryOptions({
    queryKey: queryKey(POS_KEYS.sales, "one", id),
    queryFn: () => unwrap(getPosSale({ path: { id } })),
  });

/** Bộ lọc của danh sách hóa đơn; danh sách phiếu trả lọc cùng tham số. SĐT, tên khách không ghi vào log. */
export type DocQuery = NonNullable<ListPosSalesData["query"]>;
export interface DocPage<T> {
  items: T[];
  /** Còn thì chưa phải hết danh sách. */
  nextCursor?: string;
}
/** Đường các màn của quầy. */
export const BILLS_PATH = "/kenh-ban/ban-le";
export const FIND_PATH = "/kenh-ban/tim-hoa-don";
export const RETURNS_PATH = "/kenh-ban/tra-hang";
export const SHIFT_REPORT_PATH = "/bao-cao/ket-ca";
/** Tham số trên đường link mở chi tiết hóa đơn tại chỗ (chỉ là mã, không có tên hay SĐT). */
export const BILL_PARAM = "hd";
export const BILL_OPENERS = [BILL_PARAM];

/** SĐT đủ số, đã bỏ khoảng trắng, chấm, gạch (cleanPhone). */
export const PHONE = /^\+?\d{8,15}$/u;

export interface DocCol<Row, Line> {
  id: string;
  label: string;
  /** Bề rộng và căn lề của cột. */
  className?: string;
  /** Ô của cả chứng từ (gộp các dòng sản phẩm). */
  cell?: (row: Row) => ReactNode;
  /** Ô của từng sản phẩm. */
  line?: (line: Line, row: Row) => ReactNode;
}

/** Bấm chỗ trống của dòng là mở; nút và liên kết trong dòng làm việc của chúng. */
function opener(open: () => void) {
  return (e: React.MouseEvent<HTMLElement>) => {
    const t = e.target;
    if (t instanceof Element && e.currentTarget.contains(t) && t.closest("a, button") === null) open();
  };
}

/** Bảng chứng từ: mỗi sản phẩm một dòng, các cột của chứng từ gộp ô. Điện thoại: mỗi chứng từ một thẻ `card`. */
export function DocTable<Row extends { id: string }, Line extends { id: string }>({
  rows,
  cols,
  linesOf,
  width,
  card,
  onOpen,
}: {
  rows: readonly Row[];
  cols: readonly DocCol<Row, Line>[];
  linesOf: (row: Row) => readonly Line[];
  /** Bề rộng nhỏ nhất của bảng; hẹp hơn thì cuộn ngang. */
  width: string;
  card: (row: Row) => ReactNode;
  onOpen: (row: Row) => void;
}) {
  const phone = useIsMobile();
  if (phone) {
    return (
      <ul className="divide-y divide-input">
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex cursor-pointer flex-col gap-2.5 p-3"
            onClick={opener(() => {
              onOpen(row);
            })}
          >
            {card(row)}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <Table className={cn("table-fixed", width)}>
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="bg-inherit hover:bg-inherit">
          {cols.map((c, i) => (
            <TableHead
              key={c.id}
              className={cn("text-small font-semibold text-foreground-mid", i === 0 && "pl-4", c.className)}
            >
              {c.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      {rows.map((row) => {
        const lines = linesOf(row);
        return (
          <TableBody
            key={row.id}
            className="cursor-pointer border-b border-input bg-card hover:bg-muted"
            onClick={opener(() => {
              onOpen(row);
            })}
          >
            {lines.map((line, n) => (
              <TableRow key={line.id} className={cn("bg-inherit hover:bg-inherit", n > 0 ? "border-t" : "border-0")}>
                {cols.map((c, i) =>
                  c.line !== undefined ? (
                    <TableCell key={c.id} className={cn("py-2.5 align-middle whitespace-normal", c.className)}>
                      {c.line(line, row)}
                    </TableCell>
                  ) : (
                    n === 0 && (
                      <TableCell
                        key={c.id}
                        rowSpan={lines.length}
                        className={cn("py-2.5 align-top whitespace-normal", i === 0 && "pl-4", c.className)}
                      >
                        {c.cell?.(row)}
                      </TableCell>
                    )
                  ),
                )}
              </TableRow>
            ))}
          </TableBody>
        );
      })}
    </Table>
  );
}

/** Ảnh, tên, màu và size, mã của một món. */
export function Goods({
  l,
}: {
  l: { name: string; color: string; size: string; sku: string; thumbnail?: ProductCover };
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Thumb src={thumbSrc(l.thumbnail)} />
      <div className="min-w-0">
        <div className="line-clamp-2">{l.name}</div>
        <div className="text-xs break-all text-foreground-mid">
          {[l.color, l.size].filter((x) => x !== "").join(" · ")} · {l.sku}
        </div>
      </div>
    </div>
  );
}

/** Tên khách (trống là Khách lẻ) và SĐT. */
export function Buyer({ name, phone }: { name: string; phone?: string | undefined }) {
  return (
    <div className="min-w-0">
      <div className="truncate font-semibold">{name === "" ? "Khách lẻ" : name}</div>
      {phone !== undefined && phone !== "" && (
        <div className="text-xs text-foreground-mid tabular-nums">{displayPhone(phone)}</div>
      )}
    </div>
  );
}

/** Thẻ điện thoại của một chứng từ: đầu thẻ, khách, các món, chân thẻ. */
export function DocCard<Line extends { id: string; qty: number; unitPrice: number }>({
  head,
  buyer,
  lines,
  goods,
  foot,
}: {
  head: ReactNode;
  buyer: ReactNode;
  lines: readonly Line[];
  goods: (l: Line) => ReactNode;
  foot: ReactNode;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">{head}</div>
      {buyer}
      {lines.map((l) => (
        <div key={l.id} className="flex items-start justify-between gap-3">
          {goods(l)}
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-3 border-t pt-2.5">{foot}</div>
    </>
  );
}

/** Ba ô chữ của bộ lọc: chờ ngừng gõ rồi mới hỏi máy chủ. Chữ tìm không nằm trên đường link (có thể là SĐT). */
export function useDocFilter(texts: { code: string; customer: string; product: string }) {
  const code = useDebounced(texts.code.trim());
  const customer = useDebounced(texts.customer.trim());
  const product = useDebounced(texts.product.trim());
  return {
    ...(code === "" ? {} : { code }),
    ...(customer === "" ? {} : { customer }),
    ...(product === "" ? {} : { product }),
  };
}

/** Một trang của danh sách chứng từ quầy theo bộ lọc; đổi bộ lọc là về trang đầu, đổi trang thì giữ dòng cũ mờ đi. */
export function useDocList<T>(
  topic: string,
  filter: Omit<DocQuery, "cursor">,
  fetch: (q: DocQuery) => Promise<DocPage<T>>,
  enabled = true,
) {
  const pages = useCursors(filter);
  const list = useQuery({
    queryKey: queryKey(topic, "list", filter, pages.cursor ?? ""),
    enabled,
    placeholderData: keepPreviousData,
    queryFn: () => fetch({ ...filter, ...pages.page }),
  });
  return { pages, list };
}

export const NEW_BILL_PATH = "/kenh-ban/ban-le/moi";

/** Nhãn "Đã trả một phần", "Đã trả hết"; hóa đơn chưa trả thì không có nhãn. */
export function ReturnBadge({ bill }: { bill: Pick<PosBill, "returnState"> }) {
  if (bill.returnState === "none") return null;
  return bill.returnState === "full" ? (
    <StatusBadge hue="gray">Đã trả hết</StatusBadge>
  ) : (
    <StatusBadge hue="amber">Đã trả một phần</StatusBadge>
  );
}

/** Các hình thức đã thu của hóa đơn, mỗi hình thức một dòng. */
export function payLines(b: PosBill): string[] {
  const p = b.payment;
  return [
    p.cash > 0 ? `Tiền mặt ${formatMoney(p.cash)}` : "",
    p.bankTransfer > 0 ? `Chuyển khoản ${formatMoney(p.bankTransfer)}` : "",
    p.returnCredit > 0 ? `Trừ tiền trả hàng ${formatMoney(p.returnCredit)}` : "",
  ].filter((x) => x !== "");
}

const RIGHT = "text-right";

/** Ba cột Giá bán, SL, Chiết khấu của từng sản phẩm, chung cho danh sách Bán lẻ và Trả hàng. */
export function priceCols<Row, Line extends { unitPrice: number; qty: number; discount: number }>(): DocCol<
  Row,
  Line
>[] {
  return [
    { id: "price", label: "Giá bán", className: `w-24 ${RIGHT}`, line: (l) => <Money value={l.unitPrice} /> },
    {
      id: "qty",
      label: "SL",
      className: `w-12 ${RIGHT}`,
      line: (l) => <span className="tabular-nums">{formatCount(l.qty)}</span>,
    },
    {
      id: "discount",
      label: "Chiết khấu",
      className: `w-24 ${RIGHT} max-xl:hidden`,
      line: (l) => l.discount > 0 && <Money value={l.discount} />,
    },
  ];
}
