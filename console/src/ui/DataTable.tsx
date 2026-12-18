// Bảng dữ liệu duy nhất của CRM (Task 569, mockup bộ component mục 4): sắp xếp, chọn nhiều, ⋯ mỗi dòng, tải thêm, đủ
// trạng thái tải / trống / lỗi. Đầu bảng dính khi cuộn; tên dài cắt "…" một dòng; cột số canh phải. Tải lại khi đã có
// dữ liệu thì giữ bảng cũ, có thanh mảnh chạy trên đầu và khóa mọi thao tác (không ghi chồng).
// Task 646: bấm cả dòng mở chi tiết (`onRowClick`); có chọn nhiều thì giữ lâu một dòng bằng ngón tay để chọn (D5).
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { cn } from "./cn";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  isValidElement,
  useState,
  type CSSProperties,
  type DragEventHandler,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { RowActions, type ActionMenuItem } from "./ActionMenu";
import { Button as ShadButton } from "@/components/ui/button";
import { Button } from "./Button";
import { Checkbox } from "./Choice";
import { Pager } from "./Pager";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ErrorState, type EmptyAction } from "./PageState";
import { groupDigits } from "./fieldFormat";
import { useLongPress } from "./useLongPress";

// Kiểu bảng (Task 704): Table của shadcn/ui, lớp Tailwind trên khung và trên bảng; luật cho th, td, dòng do
// màn gắn lớp (is-err, is-muted, is-open, ui-dt-flash) viết bằng biến thể con `[&_…]`. Dưới 760px bảng có `phone`
// thành thẻ: vị trí từng ô theo `data-ph` (title, badge, meta, value, row, hide).
const WRAP =
  "ui-dt-wrap @container relative overflow-hidden rounded-box border border-rule bg-paper md:has-[>.ui-dt-foot]:flex md:has-[>.ui-dt-foot]:max-h-[var(--dt-max,none)] md:has-[>.ui-dt-foot]:flex-col max-md:has-[.ui-dt-cards]:[&_.ui-dt-scroll]:max-h-none max-md:has-[.ui-dt-cards]:[&_.ui-dt-scroll]:overflow-visible";
const WRAP_WIN = "ui-dt-wrap-win lg:overflow-visible lg:[&_.ui-dt-scroll-win]:overflow-visible lg:[&_th]:top-14";
const SCROLL_FOOT =
  "md:[.ui-dt-wrap:has(>.ui-dt-foot)>&]:max-h-none md:[.ui-dt-wrap:has(>.ui-dt-foot)>&]:min-h-0 md:[.ui-dt-wrap:has(>.ui-dt-foot)>&]:flex-auto";
// Table của shadcn bọc <table> trong khung tự cuộn ngang: tắt khung đó để khung cuộn của CRM (dưới) là nơi cuộn, hàng
// tiêu đề còn dính đầu khi cuộn.
const TABLE_BOX = "[&>[data-slot=table-container]]:overflow-visible";
const SCROLL = `ui-dt-scroll max-h-[70vh] overflow-auto ${TABLE_BOX} ${SCROLL_FOOT}`;
const SCROLL_WIN = `ui-dt-scroll ui-dt-scroll-win max-h-none overflow-x-auto overflow-y-hidden ${TABLE_BOX} ${SCROLL_FOOT}`;
const TABLE = [
  "ui-dt w-full border-collapse text-small",
  "[&_th]:sticky [&_th]:top-0 [&_th]:z-1 [&_th]:border-b [&_th]:border-rule [&_th]:bg-paper [&_th]:px-2.5 [&_th]:py-2 [&_th]:font-body [&_th]:text-xs [&_th]:leading-[1.4] [&_th]:font-medium [&_th]:whitespace-nowrap [&_th]:text-label [&_th:not(.ui-dt-r)]:text-left",
  // TableHead/TableCell gốc: cao 40, không xuống dòng; bảng CRM theo DESIGN.md: tiêu đề thấp, chữ ô xuống tối đa 2 dòng.
  "[&_th]:h-auto [&_tr]:hover:bg-transparent [&_td]:whitespace-normal",
  "[&_td]:border-b [&_td]:border-rule [&_td]:px-2.5 [&_td]:py-2.25 [&_td]:align-middle [&_tbody_tr:last-child_td]:border-b-0",
  "max-[640px]:[&_:is(th,td)]:px-1.5",
  "[&_.ui-dt-r]:text-right [&_.ui-dt-r]:tabular-nums [&_.ui-dt-fixed]:whitespace-nowrap",
  "[&_.ui-dt-ck]:w-8.5 [&_.ui-dt-cell-ck_.ui-ck-row>span:last-child]:sr-only [&_.ui-dt-act]:w-11 [&_.ui-dt-act]:text-right [&_.ui-dt-act]:whitespace-nowrap",
  "[&_th.ui-dt-grow]:w-full [&_td.ui-dt-grow_.ui-dt-text]:max-w-none",
  "[&_tr.ui-dt-pad_td]:border-0 [&_tr.ui-dt-pad_td]:p-0",
  "[&_tr.ui-dt-flash_td]:bg-soft [&_tr.ui-dt-sel_td]:bg-surface [&_tr.is-err_td]:bg-soft-sale [&_tr.is-muted_td]:text-muted-foreground [&_tr.is-open_td]:bg-primary-soft",
  "[&_tr.ui-dt-click]:cursor-pointer [&_tr.ui-dt-click:not(.is-err,.is-open):hover_td]:bg-surface [&_tr.ui-dt-click:focus-visible]:outline-2 [&_tr.ui-dt-click:focus-visible]:-outline-offset-2 [&_tr.ui-dt-click:focus-visible]:outline-ink",
  "[&_tfoot_td]:border-t [&_tfoot_td]:border-rule [&_tfoot_td]:bg-surface [&_tfoot_td]:font-semibold",
].join(" ");
const LONG_PRESS =
  "ui-dt-lp [@media(hover:none)]:[&_tbody_tr]:select-none [@media(hover:none)]:[&_tbody_tr]:[-webkit-touch-callout:none]";
const CARDS = [
  "ui-dt-cards max-md:block max-md:w-full max-md:[&_thead]:hidden max-md:[&_:is(tbody,tfoot)]:block max-md:[&_:is(tbody,tfoot)]:w-full",
  "max-md:[&_:is(tbody,tfoot)_tr]:grid max-md:[&_:is(tbody,tfoot)_tr]:grid-cols-[minmax(0,1fr)_fit-content(50%)_auto] max-md:[&_:is(tbody,tfoot)_tr]:items-center max-md:[&_:is(tbody,tfoot)_tr]:gap-x-3 max-md:[&_:is(tbody,tfoot)_tr]:gap-y-1.5 max-md:[&_:is(tbody,tfoot)_tr]:border-t max-md:[&_:is(tbody,tfoot)_tr]:border-rule max-md:[&_:is(tbody,tfoot)_tr]:px-4 max-md:[&_:is(tbody,tfoot)_tr]:py-3",
  "max-md:[&_tbody_tr:first-child]:border-t-0 max-md:[&_tbody_tr.ui-dt-sel]:bg-surface max-md:[&_tbody_tr.is-open]:bg-primary-soft max-md:[&_tfoot_tr]:bg-surface",
  "max-md:[&_:is(tbody,tfoot)_td]:block max-md:[&_:is(tbody,tfoot)_td]:h-auto max-md:[&_:is(tbody,tfoot)_td]:min-w-0 max-md:[&_:is(tbody,tfoot)_td]:border-0 max-md:[&_:is(tbody,tfoot)_td]:p-0 max-md:[&_:is(tbody,tfoot)_td]:text-left",
  "max-md:[&_.ui-dt-text]:max-w-none max-md:[&_.ui-dt-fixed:has(>.wrap-any)]:whitespace-normal max-md:[&_.ui-dt-fixed:has(>.wrap-any)]:wrap-anywhere",
  "max-md:[&_td[data-ph=title]]:col-start-1 max-md:[&_td[data-ph=title]]:row-start-1 max-md:[&_td[data-ph=title]]:font-medium max-md:[&_td[data-ph=title]]:wrap-anywhere",
  "max-md:[&_td[data-ph=badge]]:col-start-2 max-md:[&_td[data-ph=badge]]:row-start-1 max-md:[&_td[data-ph=badge]]:justify-self-end max-md:[&_td[data-ph=badge]]:text-right max-md:[&_td[data-ph=badge]_.ui-chip]:whitespace-normal",
  "max-md:[&_td[data-ph=meta]]:col-start-1 max-md:[&_td[data-ph=meta]]:text-small max-md:[&_td[data-ph=meta]]:text-muted-foreground",
  "max-md:[&_td[data-ph=value]]:col-start-2 max-md:[&_td[data-ph=value]]:justify-self-end max-md:[&_td[data-ph=value]]:text-right max-md:[&_td[data-ph=value]]:font-semibold",
  "max-md:[&_td[data-ph=hide]]:hidden max-md:[&_td.ui-dt-ck]:hidden max-md:[&_td.ui-dt-act]:col-start-3 max-md:[&_td.ui-dt-act]:row-start-1 max-md:[&_td.ui-dt-act]:justify-self-end",
  "max-md:[&_td[data-ph=row]]:col-span-2 max-md:[&_td[data-ph=row]]:flex max-md:[&_td[data-ph=row]]:items-baseline max-md:[&_td[data-ph=row]]:justify-between max-md:[&_td[data-ph=row]]:gap-3 max-md:[&_td[data-ph=row]]:text-small max-md:[&_td[data-ph=row][data-label]]:before:flex-none max-md:[&_td[data-ph=row][data-label]]:before:text-muted-foreground max-md:[&_td[data-ph=row][data-label]]:before:content-[attr(data-label)] max-md:[&_td[data-ph=row]>*]:min-w-0 max-md:[&_td[data-ph=row]>*]:text-right",
].join(" ");
const TEXT =
  "ui-dt-text [--dt-w:clamp(120px,calc((100cqw_-_130px_*_var(--dt-nf,0)_-_60px)_/_var(--dt-nt,1)_-_20px),360px)] max-w-(--dt-w) min-w-[min(var(--dt-w),4em)] wrap-break-word";
const TEXT_CLAMP = `${TEXT} line-clamp-2 has-[>.ui-chip:only-child]:max-w-none has-[>.ui-chip:only-child]:overflow-visible`;
const TEXT_FREE = `${TEXT} ui-dt-free block overflow-visible has-[input,select,textarea]:max-w-none has-[input,select,textarea]:min-w-0`;
const TEXT_ONE = `${TEXT} ui-dt-one block truncate`;

export interface DataColumn<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: "right";
  /** Bấm tiêu đề để sắp xếp (gọi `onSort(key)`; bên gọi quyết định chiều). */
  sortable?: boolean;
  /** Kiểu cột (Task 661): `text` (mặc định) là chữ như tên, SKU, ghi chú: rộng tối đa 360px, tối đa 2 dòng rồi cắt "…",
   * chuỗi dài không dấu cách tự bẻ. `money`, `number` canh phải, `date` canh trái; cả ba không bao giờ xuống dòng hay bị cắt. */
  kind?: "text" | "money" | "number" | "date";
  /** Cắt chữ dài "…" ở một dòng (đọc đủ ở màn chi tiết); chỉ cho cột chữ. */
  truncate?: boolean;
  width?: string;
  /** Cột chữ chính (tên): chiếm phần bề ngang còn lại của bảng, một dòng cắt "…" (không bị chia đều với cột khác). */
  grow?: boolean;
  /** Vị trí trong thẻ trên điện thoại (dưới 760px, ux-0312): `title` dòng đầu bên trái (mặc định: cột chữ đầu tiên),
   * `badge` dòng đầu bên phải (chip trạng thái), `meta` dòng phụ bên trái, `value` bên phải dòng phụ (tiền), `hide` bỏ
   * trên điện thoại. Không khai: một dòng "nhãn cột · giá trị". Bảng ảo (`virtual`) giữ dạng bảng cuộn ngang. */
  phone?: "title" | "badge" | "meta" | "value" | "hide";
  /** Ô ở chân bảng (tổng); không cột nào khai thì không có chân bảng. */
  footer?: ReactNode;
}

export interface DataTableSort {
  key: string;
  dir: "asc" | "desc";
}

export interface DataTableMore {
  shown: number;
  total?: number;
  /** Máy chủ còn trang tiếp (còn nextCursor): chưa được coi là "hết". */
  hasMore: boolean;
  noun: string;
  /** Số dòng mỗi lần tải thêm, để ghi lên nút ("Tải thêm 50"). */
  step?: number;
  onMore: () => void;
  loading?: boolean;
}

export interface RowDrag {
  draggable?: boolean;
  dataKey?: string;
  onDragStart?: DragEventHandler<HTMLTableRowElement>;
  onDragEnd?: DragEventHandler<HTMLTableRowElement>;
  onDragOver?: DragEventHandler<HTMLTableRowElement>;
  onDrop?: DragEventHandler<HTMLTableRowElement>;
}

export interface DataTableProps<T> {
  /** Tên bảng cho trình đọc màn hình. */
  caption: string;
  columns: readonly DataColumn<T>[];
  /** undefined khi chưa có dữ liệu (đang tải lần đầu hoặc lỗi). */
  rows: readonly T[] | undefined;
  rowKey: (row: T) => string;
  sort?: DataTableSort;
  onSort?: (key: string) => void;
  selection?: { selected: ReadonlySet<string>; onChange: (next: Set<string>) => void; rowLabel: (row: T) => string };
  rowActions?: (row: T) => readonly ActionMenuItem[];
  /** Bấm cả dòng (hay Enter khi dòng có tiêu điểm) để mở chi tiết (Task 646). Không chạy khi bấm ô chọn, nút, liên kết,
   * ô nhập trong dòng, khi đang bôi đen chữ, khi bảng đang tải lại. Trên điện thoại, đang có dòng chọn thì chạm dòng là
   * bật/tắt chọn thay vì mở. */
  onRowClick?: (row: T) => void;
  /** Lớp thêm của dòng: `ui-dt-flash` (vừa đổi), `is-err` (lỗi), `is-muted` (mờ), `is-open` (đang mở ở khung chi tiết); không dùng để đổi bố cục. */
  rowClass?: (row: T) => string | undefined;
  /** Dòng kéo thả được (vd. đổi thứ tự biến thể): thuộc tính kéo và `data-key` của dòng; không đổi bố cục. */
  rowDrag?: (row: T) => RowDrag | undefined;
  actionsLabel?: (row: T) => string;
  /** Đang tải lần đầu (chưa có dữ liệu): khung xương đúng số cột. */
  loading?: boolean;
  loadingLabel?: string;
  /** Tải lại khi đã có dữ liệu: giữ bảng, thanh chạy, khóa thao tác. */
  refreshing?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty?: { title: string; text?: ReactNode; action?: EmptyAction; secondary?: EmptyAction };
  /** Rỗng vì đang lọc (khác rỗng thật). */
  filtered?: boolean;
  filteredText?: ReactNode;
  onClearFilters?: () => void;
  more?: DataTableMore;
  /** Bảng rất dài (hàng trăm dòng): chỉ dựng dòng đang thấy (cộng `overscan` mỗi phía), hai dòng đệm giữ chiều cao.
   * Mọi dòng phải cao cố định `rowHeight` (tên dài cắt "…"). Cuộn tới dòng cuối thì gọi `onNearEnd`. */
  virtual?: { rowHeight: number; overscan?: number; onNearEnd?: () => void };
}

const SKELETON_ROWS = 3;

/** Biến CSS của bảng: số cột chữ và số cột còn lại (xem `.ui-dt-text` ở ui.css). */
interface TableVars extends CSSProperties {
  "--dt-nt": number;
  "--dt-nf": number;
}

/** Phần tử tự xử lý bấm bên trong dòng: bấm vào đó không mở dòng. */
const INTERACTIVE =
  'a, button, input, select, textarea, label, summary, [role="button"], [role="menuitem"], [role="checkbox"], [contenteditable="true"]';

/** Cột tiền, số, ngày: giữ nguyên một dòng, không cắt. */
function isFixedKind(c: { kind?: string; align?: string }): boolean {
  return c.kind === "money" || c.kind === "number" || c.kind === "date" || c.align === "right";
}

function rightAligned(c: { kind?: string; align?: string }): boolean {
  return c.align === "right" || c.kind === "money" || c.kind === "number";
}

/** Ô chỉ có chữ (chuỗi, số, hay một thẻ chỉ bọc chuỗi như liên kết tên): kẹp dòng được. Ô nhiều phần (chip, nút, nhiều
 * dòng) tự quản chữ dài của từng phần, nên chỉ giới hạn bề ngang và cho bẻ chữ. */
function isPlainText(content: ReactNode): boolean {
  if (typeof content === "string" || typeof content === "number") return true;
  return isValidElement<{ children?: unknown }>(content) && typeof content.props.children === "string";
}

function fromInteractive(target: EventTarget, row: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  const hit = target.closest(INTERACTIVE);
  return hit !== null && hit !== row && row.contains(hit);
}

function selectingText(): boolean {
  const s = window.getSelection();
  return s !== null && !s.isCollapsed && s.toString().length > 0;
}

interface Win {
  items: readonly { index: number; start: number; end: number }[];
  margin: number;
  total: number;
  bodyRef: (el: HTMLTableSectionElement | null) => void;
}

/** Khung cuộn ảo: hook của virtualizer chỉ chạy khi bảng khai `virtual` (bảng thường không đụng cuộn trang). */
function VirtualHost<T>(p: DataTableProps<T>) {
  const virt = p.virtual;
  const [margin, setMargin] = useState(0);
  const bodyEl = useRef<HTMLTableSectionElement | null>(null);
  const bodyRef = useCallback((el: HTMLTableSectionElement | null) => {
    bodyEl.current = el;
  }, []);
  // Đo lúc gắn và đo lại khi bố cục trang đổi (dòng meta, băng báo phía trên đổi chiều cao): scrollMargin lệch thì
  // đệm đầu/cuối sai, cuộn nhảy và dòng cuối không vào cửa sổ để gọi onNearEnd.
  useLayoutEffect(() => {
    const measure = () => {
      const el = bodyEl.current;
      if (el !== null) setMargin(Math.round(el.getBoundingClientRect().top + window.scrollY));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    return () => {
      ro.disconnect();
    };
  }, []);
  const count = p.rows?.length ?? 0;
  const v = useWindowVirtualizer({
    count,
    estimateSize: () => virt?.rowHeight ?? 0,
    overscan: virt?.overscan ?? 8,
    scrollMargin: margin,
  });
  const items = v.getVirtualItems();
  const lastIndex = items.at(-1)?.index ?? -1;
  const onNearEnd = virt?.onNearEnd;
  useEffect(() => {
    if (onNearEnd !== undefined && count > 0 && lastIndex >= count - 1) onNearEnd();
  }, [onNearEnd, lastIndex, count]);
  return <DataTableView {...p} win={{ items, margin, total: v.getTotalSize(), bodyRef }} />;
}

export const PAGE_SIZES: readonly number[] = [20, 50, 100];
const DEFAULT_SIZE = 50;
const SIZE_KEY = "crm.pageSize";

function readSize(): number {
  try {
    const n = Number(globalThis.localStorage.getItem(SIZE_KEY));
    return PAGE_SIZES.includes(n) ? n : DEFAULT_SIZE;
  } catch {
    return DEFAULT_SIZE;
  }
}

/**
 * Phân trang số trên các dòng đã tải (chủ shop 10/12: bảng có số trang và chọn số dòng mỗi trang, không "Tải thêm").
 * Máy chủ vẫn trả theo con trỏ: sang trang chưa đủ dòng thì tự gọi `more.onMore` cho tới khi đủ hoặc hết.
 * Đổi dòng đầu danh sách (đổi bộ lọc, sắp xếp) thì về trang 1. Số dòng/trang nhớ trong trình duyệt.
 * shortcut: chưa có tổng (more.total) thì số trang cuối là "trang đã tải + 1"; có tổng thì đúng số trang.
 */
export function usePaging<T>(
  rows: readonly T[] | undefined,
  more: DataTableMore | undefined,
  rowKey: (row: T) => string,
  locked = false,
) {
  const [size, setSizeState] = useState(readSize);
  const [page, setPage] = useState(1);
  const total = rows?.length ?? 0;
  const firstKey = rows !== undefined && rows.length > 0 && rows[0] !== undefined ? rowKey(rows[0]) : "";
  const [seenFirst, setSeenFirst] = useState(firstKey);
  if (seenFirst !== firstKey) {
    setSeenFirst(firstKey);
    setPage(1);
  }
  const hasMore = more?.hasMore === true;
  const loadedPages = Math.max(1, Math.ceil(total / size));
  const pageCount =
    more?.total !== undefined ? Math.max(1, Math.ceil(more.total / size)) : loadedPages + (hasMore ? 1 : 0);
  // Trang muốn tới là `page`; trang đang hiện chỉ là trang đã có dòng (chờ tải hay tải lỗi thì ở lại trang cũ, không hiện bảng rỗng).
  const cur = Math.min(page, loadedPages, pageCount);
  const loading = more?.loading === true;
  const onMore = more?.onMore;
  // Mỗi mức số dòng đã tải chỉ hỏi thêm một lần (onMore đổi mỗi lần vẽ, không dùng làm điều kiện chạy lại).
  const asked = useRef(-1);
  const onMoreRef = useRef(onMore);
  useEffect(() => {
    onMoreRef.current = onMore;
  });
  useEffect(() => {
    // Trang đang muốn tới chưa đủ dòng mà máy chủ còn: lấy tiếp (một lần cho mỗi mức số dòng đã tải).
    if (!hasMore || loading || total >= page * size) return;
    if (asked.current === total) return;
    asked.current = total;
    onMoreRef.current?.();
  }, [hasMore, loading, total, page, size]);
  const from = total === 0 ? 0 : (cur - 1) * size + 1;
  const to = Math.min(total, cur * size);
  const noun = more?.noun ?? "dòng";
  const text =
    more?.total !== undefined
      ? `${groupDigits(from)}–${groupDigits(to)} trên ${groupDigits(more.total)} ${noun}`
      : `${groupDigits(from)}–${groupDigits(to)}${hasMore ? ` · còn nữa` : ` / ${groupDigits(total)} ${noun}`}`;
  const footer =
    more === undefined ? null : (
      <div className="ui-dt-foot flex flex-none flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-rule bg-surface px-3 py-2 text-small text-label">
        <span className="ui-dt-foot-t" aria-live="polite">
          {text}
        </span>
        <Pager
          page={cur}
          pageCount={pageCount}
          onPage={setPage}
          pageSize={size}
          pageSizes={PAGE_SIZES}
          onPageSize={(n) => {
            try {
              globalThis.localStorage.setItem(SIZE_KEY, String(n));
            } catch {
              /* không lưu được thì thôi: chỉ là nhớ lựa chọn */
            }
            setSizeState(n);
            setPage(1);
          }}
          disabled={locked || loading}
        />
      </div>
    );
  return {
    rows: more === undefined || rows === undefined ? rows : rows.slice((cur - 1) * size, cur * size),
    footer,
  };
}

/** Bảng có phân trang vừa khung nhìn (chủ shop 10/12): chiều cao tối đa = phần còn lại của cửa sổ dưới đỉnh bảng, nên chân
 * trang luôn thấy mà không phải cuộn trang; dòng dài hơn thì cuộn trong bảng. Điện thoại để trang cuộn bình thường. */
function useFitViewport(ref: { current: HTMLElement | null }, enabled: boolean, deps: unknown) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || el === null) return;
    const fit = () => {
      if (window.innerWidth < 760) {
        el.style.removeProperty("--dt-max");
        return;
      }
      const top = el.getBoundingClientRect().top + window.scrollY;
      el.style.setProperty("--dt-max", `${String(Math.max(320, window.innerHeight - top - 16))}px`);
    };
    fit();
    window.addEventListener("resize", fit);
    const ro = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fit);
    if (el.parentElement !== null) ro?.observe(el.parentElement);
    return () => {
      window.removeEventListener("resize", fit);
      ro?.disconnect();
    };
  }, [ref, enabled, deps]);
}

function PagedHost<T>(p: DataTableProps<T>) {
  const paging = usePaging(p.rows, p.more, p.rowKey, p.refreshing === true);
  return <DataTableView {...p} rows={paging.rows} more={undefined} foot={paging.footer} />;
}

export function DataTable<T>(props: DataTableProps<T>) {
  const p = useKeepRows(props);
  if (p.virtual !== undefined) return <VirtualHost {...p} />;
  return p.more === undefined ? <DataTableView {...p} /> : <PagedHost {...p} />;
}

// Đổi tab, lọc, trang khiến danh sách mới chưa về (rows undefined, loading): giữ dòng lần trước, mờ và khóa như tải lại,
// thay vì nháy sang khung xương rồi nhảy bố cục (chủ shop 19/12: "chuyển tab thì giật"). Chỉ khi cùng bộ cột (cùng
// loại dòng) và lần trước có dòng (rỗng thì khung xương, không hiện câu trống của danh sách mới); lỗi thì quên dòng
// cũ để lần tải sau không hiện dữ liệu trước lỗi.
function useKeepRows<T>(p: DataTableProps<T>): DataTableProps<T> {
  const [last, setLast] = useState<{ cols: string; rows: readonly T[] } | undefined>(undefined);
  const cols = p.columns.map((c) => c.key).join("\u0000");
  const failed = p.error !== undefined && p.error !== null;
  if (failed && last !== undefined) setLast(undefined);
  if (!failed && p.rows !== undefined && (last?.rows !== p.rows || last.cols !== cols)) setLast({ cols, rows: p.rows });
  if (
    !failed &&
    p.rows === undefined &&
    p.loading === true &&
    last !== undefined &&
    last.rows.length > 0 &&
    last.cols === cols
  )
    return { ...p, rows: last.rows, refreshing: true };
  return p;
}

function DataTableView<T>(p: DataTableProps<T> & { win?: Win; foot?: ReactNode }) {
  const base = useId();
  const locked = p.refreshing === true;
  const hasError = p.error !== undefined && p.error !== null;
  const virt = p.virtual;
  const win = p.win;
  const wrapRef = useRef<HTMLDivElement>(null);
  useFitViewport(wrapRef, p.foot !== undefined, p.rows?.length);
  const longPress = useLongPress({ disabled: locked || p.selection === undefined });
  // Loại con trỏ của lần nhấn gần nhất: chạm khi đang có dòng chọn thì bấm dòng là bật/tắt chọn.
  const lastPointer = useRef("mouse");
  if (hasError) return <ErrorState error={p.error} title="Không tải được danh sách" onRetry={p.onRetry} />;
  if (p.rows === undefined) {
    if (p.loading !== true) return null;
    return <Skeleton cols={p.columns.length + (p.selection ? 1 : 0)} label={p.loadingLabel ?? "Đang tải"} />;
  }
  if (p.rows.length === 0) {
    if (p.filtered === true) {
      return (
        <EmptyState
          title="Không có kết quả nào khớp"
          text={p.filteredText ?? "Bỏ bớt bộ lọc để xem thêm."}
          action={p.onClearFilters ? { label: "Bỏ mọi bộ lọc", onClick: p.onClearFilters } : undefined}
        />
      );
    }
    return (
      <EmptyState
        title={p.empty?.title ?? "Chưa có dữ liệu"}
        text={p.empty?.text}
        action={p.empty?.action}
        secondary={p.empty?.secondary}
      />
    );
  }

  const all = p.rows;
  const rows =
    win === undefined
      ? all
      : win.items.flatMap((it) => {
          const r = all.at(it.index);
          return r === undefined ? [] : [r];
        });
  const vFirst = win?.items.at(0);
  const vLast = win?.items.at(-1);
  const padTop = win === undefined || vFirst === undefined ? 0 : vFirst.start - win.margin;
  const padBottom = win === undefined || vLast === undefined ? 0 : win.total - (vLast.end - win.margin);
  const cols = p.columns.length + (p.selection ? 1 : 0) + (p.rowActions ? 1 : 0);
  const sel = p.selection;
  const keys = all.map(p.rowKey);
  const chosen = sel ? keys.filter((k) => sel.selected.has(k)).length : 0;
  const allOn = all.length > 0 && chosen === all.length;
  // Số cột chữ (chia nhau bề ngang còn lại) và số cột còn lại, để CSS tính độ rộng tối đa của cột chữ.
  const nText = Math.max(1, p.columns.filter((c) => !isFixedKind(c)).length);
  const tableVars: TableVars = { "--dt-nt": nText, "--dt-nf": cols - nText };
  const hasFooter = p.columns.some((c) => c.footer !== undefined);
  // Thẻ trên điện thoại: cột nào khai `phone` theo khai; không cột nào là `title` thì cột chữ đầu tiên làm tiêu đề thẻ.
  const titleKey = p.columns.some((c) => c.phone === "title")
    ? undefined
    : p.columns.find((c) => c.phone === undefined && !isFixedKind(c))?.key;
  const phoneRole = (c: DataColumn<T>) => c.phone ?? (c.key === titleKey ? "title" : "row");
  const cards = virt === undefined;
  const toggleAll = (on: boolean) => {
    if (!sel) return;
    const next = new Set(sel.selected);
    for (const k of keys) {
      if (on) next.add(k);
      else next.delete(k);
    }
    sel.onChange(next);
  };
  const toggleOne = (k: string, on: boolean) => {
    if (!sel) return;
    const next = new Set(sel.selected);
    if (on) next.add(k);
    else next.delete(k);
    sel.onChange(next);
  };
  const clickable = p.onRowClick !== undefined;
  const rowClick = (row: T, k: string, e: MouseEvent<HTMLTableRowElement>) => {
    const pointer = lastPointer.current;
    lastPointer.current = "mouse";
    if (locked || fromInteractive(e.target, e.currentTarget)) return;
    if (sel !== undefined && sel.selected.size > 0 && (pointer === "touch" || pointer === "pen")) {
      toggleOne(k, !sel.selected.has(k));
      return;
    }
    if (selectingText()) return;
    p.onRowClick?.(row);
  };
  const rowKeyDown = (row: T, e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.key !== "Enter" || e.target !== e.currentTarget || locked) return;
    e.preventDefault();
    p.onRowClick?.(row);
  };

  return (
    <div ref={wrapRef} className={cn(WRAP, win !== undefined && WRAP_WIN)}>
      {locked && (
        <div
          className="ui-dt-bar absolute inset-x-0 top-0 z-2 h-0.75 animate-pulse bg-linear-to-r from-transparent via-ink to-transparent motion-reduce:animate-none"
          aria-hidden="true"
        />
      )}
      {/* Bảng ảo cuộn theo cửa sổ (useWindowVirtualizer): khung không được tự cuộn dọc, nếu không bộ ảo hóa không thấy
          cuộn và chỉ dựng vài chục dòng đầu (reviewer gộp Task 574). */}
      <div className={win === undefined ? SCROLL : SCROLL_WIN}>
        <Table
          className={cn(TABLE, sel && LONG_PRESS, cards && CARDS)}
          style={tableVars}
          aria-label={p.caption}
          aria-busy={locked ? true : undefined}
        >
          <TableHeader>
            <TableRow>
              {sel && (
                <TableHead scope="col" className="ui-dt-ck">
                  <span className="ui-dt-cell-ck">
                    <Checkbox
                      label="Chọn tất cả"
                      checked={allOn}
                      indeterminate={chosen > 0 && !allOn}
                      disabled={locked}
                      onChange={toggleAll}
                    />
                  </span>
                </TableHead>
              )}
              {p.columns.map((c) => {
                const active = p.sort?.key === c.key ? p.sort : undefined;
                return (
                  <TableHead
                    key={c.key}
                    scope="col"
                    className={
                      `${rightAligned(c) ? "ui-dt-r " : ""}${active ? "ui-dt-sorted " : ""}${c.grow === true ? "ui-dt-grow" : ""}`.trim() ||
                      undefined
                    }
                    style={c.width ? { width: c.width } : undefined}
                    aria-sort={active ? (active.dir === "asc" ? "ascending" : "descending") : undefined}
                  >
                    {c.sortable === true ? (
                      <ShadButton
                        variant="ghost"
                        className="ui-dt-sort h-auto gap-0 rounded-none border-0 p-0 [font:inherit] text-title hover:bg-transparent hover:text-title focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink focus-visible:ring-0 active:not-aria-[haspopup]:translate-y-0 disabled:pointer-events-auto disabled:cursor-not-allowed disabled:text-label disabled:opacity-100"
                        disabled={locked}
                        onClick={() => {
                          p.onSort?.(c.key);
                        }}
                      >
                        {c.header}
                        {active && (
                          <span aria-hidden="true" className="ml-1 inline-block align-[-2px]">
                            {active.dir === "asc" ? (
                              <ArrowUpIcon className="size-3.5" />
                            ) : (
                              <ArrowDownIcon className="size-3.5" />
                            )}
                          </span>
                        )}
                      </ShadButton>
                    ) : (
                      c.header
                    )}
                  </TableHead>
                );
              })}
              {p.rowActions && (
                <TableHead scope="col" className="ui-dt-act">
                  <span className="sr-only">Thao tác</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody ref={win?.bodyRef}>
            {padTop > 0 && (
              <TableRow className="ui-dt-pad" aria-hidden="true">
                <TableCell colSpan={cols} style={{ height: padTop }} />
              </TableRow>
            )}
            {rows.map((row) => {
              const k = p.rowKey(row);
              const on = sel?.selected.has(k) === true;
              const lp = sel
                ? longPress(() => {
                    if (!sel.selected.has(k)) toggleOne(k, true);
                  })
                : undefined;
              return (
                <TableRow
                  key={k}
                  className={
                    [on ? "ui-dt-sel" : "", clickable ? "ui-dt-click" : "", p.rowClass?.(row) ?? ""]
                      .filter((c) => c !== "")
                      .join(" ") || undefined
                  }
                  tabIndex={clickable ? 0 : undefined}
                  {...lp}
                  onPointerDown={(e) => {
                    lastPointer.current = e.pointerType;
                    lp?.onPointerDown(e);
                  }}
                  onClick={
                    clickable || sel
                      ? (e) => {
                          rowClick(row, k, e);
                        }
                      : undefined
                  }
                  onKeyDown={
                    clickable
                      ? (e) => {
                          rowKeyDown(row, e);
                        }
                      : undefined
                  }
                  style={virt ? { height: virt.rowHeight } : undefined}
                  data-key={p.rowDrag?.(row)?.dataKey}
                  draggable={p.rowDrag?.(row)?.draggable}
                  onDragStart={p.rowDrag?.(row)?.onDragStart}
                  onDragEnd={p.rowDrag?.(row)?.onDragEnd}
                  onDragOver={p.rowDrag?.(row)?.onDragOver}
                  onDrop={p.rowDrag?.(row)?.onDrop}
                >
                  {sel && (
                    <TableCell className="ui-dt-ck">
                      <span className="ui-dt-cell-ck">
                        <Checkbox
                          label={sel.rowLabel(row)}
                          checked={on}
                          disabled={locked}
                          onChange={(v) => {
                            toggleOne(k, v);
                          }}
                        />
                      </span>
                    </TableCell>
                  )}
                  {p.columns.map((c) => {
                    const content = c.cell(row);
                    const fixed = isFixedKind(c);
                    // Bảng ảo: mọi dòng cao đúng `rowHeight`, nên chữ luôn một dòng.
                    const oneLine = c.truncate === true || virt !== undefined;
                    const plain = isPlainText(content);
                    const cls = `${rightAligned(c) ? "ui-dt-r " : ""}${fixed ? "ui-dt-fixed" : oneLine && plain ? "ui-dt-trunc" : ""}${c.grow === true ? " ui-dt-grow" : ""}`;
                    const wrapCls = !plain ? TEXT_FREE : oneLine ? TEXT_ONE : TEXT_CLAMP;
                    return (
                      <TableCell
                        key={c.key}
                        className={cls.trim() || undefined}
                        title={!fixed && oneLine && typeof content === "string" ? content : undefined}
                        data-ph={phoneRole(c)}
                        data-label={typeof c.header === "string" ? c.header : undefined}
                      >
                        {fixed ? content : <div className={wrapCls}>{content}</div>}
                      </TableCell>
                    );
                  })}
                  {p.rowActions && (
                    <TableCell className="ui-dt-act">
                      <RowActions
                        label={p.actionsLabel?.(row) ?? "Thao tác"}
                        items={p.rowActions(row)}
                        disabled={locked}
                      />
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
            {padBottom > 0 && (
              <TableRow className="ui-dt-pad" aria-hidden="true">
                <TableCell colSpan={cols} style={{ height: padBottom }} />
              </TableRow>
            )}
          </TableBody>
          {hasFooter && (
            <TableFooter>
              <TableRow>
                {sel && <TableCell data-ph="hide" />}
                {/* Điện thoại: dòng tổng thành một thẻ; ô cột tiêu đề (thường "Tổng") đứng đầu, ô khác "nhãn · giá trị". */}
                {p.columns.map((c) => (
                  <TableCell
                    key={c.key}
                    className={rightAligned(c) ? "ui-dt-r" : undefined}
                    data-ph={c.footer === undefined ? "hide" : c.key === titleKey ? "title" : "row"}
                    data-label={c.key !== titleKey && typeof c.header === "string" ? c.header : undefined}
                  >
                    {c.footer}
                  </TableCell>
                ))}
                {p.rowActions && <TableCell data-ph="hide" />}
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>
      {p.more && <MoreBar more={p.more} locked={locked} id={`${base}-more`} />}
      {p.foot}
    </div>
  );
}

function MoreBar({ more, locked, id }: { more: DataTableMore; locked: boolean; id: string }) {
  const left = more.total !== undefined ? Math.max(0, more.total - more.shown) : undefined;
  const n = more.step !== undefined ? (left !== undefined ? Math.min(more.step, left) : more.step) : left;
  const text =
    more.total !== undefined
      ? `${groupDigits(more.shown)} trên ${groupDigits(more.total)} ${more.noun}`
      : more.hasMore
        ? `Đang xem ${String(more.shown)} ${more.noun}, còn nữa`
        : `Đã xem hết ${String(more.shown)} ${more.noun}`;
  return (
    <div className="ui-dt-more flex items-center justify-between gap-2 border-t border-rule bg-surface px-2.5 py-2 text-small">
      <span id={id}>{text}</span>
      {more.hasMore && (
        <Button
          size="sm"
          loading={more.loading === true}
          loadingLabel="Đang tải thêm…"
          disabled={locked}
          onClick={more.onMore}
          aria-describedby={id}
        >
          {n !== undefined && n > 0 ? `Tải thêm ${String(n)}` : "Tải thêm"}
        </Button>
      )}
    </div>
  );
}

function Skeleton({ cols, label }: { cols: number; label: string }) {
  return (
    <div className={WRAP} role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="ui-dt-sk grid px-2.5" aria-hidden="true">
        {Array.from({ length: SKELETON_ROWS }, (_, r) => (
          <div
            className="ui-dt-skrow grid gap-4 border-b border-rule py-3.5"
            key={r}
            style={{ gridTemplateColumns: `repeat(${String(cols)}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }, (_, c) => (
              <span
                className="ui-sk block h-2.5 animate-pulse rounded-lg bg-linear-to-r from-surface via-surface-strong to-surface motion-reduce:animate-none"
                key={c}
                style={{ width: `${String(40 + ((r * 3 + c * 7) % 5) * 12)}%` }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
