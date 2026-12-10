// Bảng dữ liệu duy nhất của CRM (Task 569, mockup bộ component mục 4): sắp xếp, chọn nhiều, ⋯ mỗi dòng, tải thêm, đủ
// trạng thái tải / trống / lỗi. Đầu bảng dính khi cuộn; tên dài cắt "…" một dòng; cột số canh phải. Tải lại khi đã có
// dữ liệu thì giữ bảng cũ, có thanh mảnh chạy trên đầu và khóa mọi thao tác (không ghi chồng).
// Task 646: bấm cả dòng mở chi tiết (`onRowClick`); có chọn nhiều thì giữ lâu một dòng bằng ngón tay để chọn (D5).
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
import { ActionMenu, type ActionMenuItem } from "./ActionMenu";
import { Button } from "./Button";
import { Checkbox } from "./Choice";
import { Pager } from "./Pager";
import { EmptyState, ErrorState, type EmptyAction } from "./PageState";
import { groupDigits } from "./fieldFormat";
import { useLongPress } from "./useLongPress";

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
      <div className="ui-dt-foot">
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

export function DataTable<T>(p: DataTableProps<T>) {
  if (p.virtual !== undefined) return <VirtualHost {...p} />;
  return p.more === undefined ? <DataTableView {...p} /> : <PagedHost {...p} />;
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
    <div ref={wrapRef} className={win === undefined ? "ui-dt-wrap" : "ui-dt-wrap ui-dt-wrap-win"}>
      {locked && <div className="ui-dt-bar" aria-hidden="true" />}
      {/* Bảng ảo cuộn theo cửa sổ (useWindowVirtualizer): khung không được tự cuộn dọc, nếu không bộ ảo hóa không thấy
          cuộn và chỉ dựng vài chục dòng đầu (reviewer gộp Task 574). */}
      <div className={win === undefined ? "ui-dt-scroll" : "ui-dt-scroll ui-dt-scroll-win"}>
        <table
          className={["ui-dt", sel ? "ui-dt-lp" : "", cards ? "ui-dt-cards" : ""].filter((c) => c !== "").join(" ")}
          style={tableVars}
          aria-label={p.caption}
          aria-busy={locked ? true : undefined}
        >
          <thead>
            <tr>
              {sel && (
                <th scope="col" className="ui-dt-ck">
                  <span className="ui-dt-cell-ck">
                    <Checkbox
                      label="Chọn tất cả"
                      checked={allOn}
                      indeterminate={chosen > 0 && !allOn}
                      disabled={locked}
                      onChange={toggleAll}
                    />
                  </span>
                </th>
              )}
              {p.columns.map((c) => {
                const active = p.sort?.key === c.key ? p.sort : undefined;
                return (
                  <th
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
                      <button
                        type="button"
                        className="ui-dt-sort"
                        disabled={locked}
                        onClick={() => {
                          p.onSort?.(c.key);
                        }}
                      >
                        {c.header}
                        <span aria-hidden="true">{active ? (active.dir === "asc" ? " ▲" : " ▼") : ""}</span>
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
              {p.rowActions && (
                <th scope="col" className="ui-dt-act">
                  <span className="sr-only">Thao tác</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody ref={win?.bodyRef}>
            {padTop > 0 && (
              <tr className="ui-dt-pad" aria-hidden="true">
                <td colSpan={cols} style={{ height: padTop }} />
              </tr>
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
                <tr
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
                    <td className="ui-dt-ck">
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
                    </td>
                  )}
                  {p.columns.map((c) => {
                    const content = c.cell(row);
                    const fixed = isFixedKind(c);
                    // Bảng ảo: mọi dòng cao đúng `rowHeight`, nên chữ luôn một dòng.
                    const oneLine = c.truncate === true || virt !== undefined;
                    const plain = isPlainText(content);
                    const cls = `${rightAligned(c) ? "ui-dt-r " : ""}${fixed ? "ui-dt-fixed" : oneLine && plain ? "ui-dt-trunc" : ""}${c.grow === true ? " ui-dt-grow" : ""}`;
                    const wrapCls = !plain ? "ui-dt-text ui-dt-free" : oneLine ? "ui-dt-text ui-dt-one" : "ui-dt-text";
                    return (
                      <td
                        key={c.key}
                        className={cls.trim() || undefined}
                        title={!fixed && oneLine && typeof content === "string" ? content : undefined}
                        data-ph={phoneRole(c)}
                        data-label={typeof c.header === "string" ? c.header : undefined}
                      >
                        {fixed ? content : <div className={wrapCls}>{content}</div>}
                      </td>
                    );
                  })}
                  {p.rowActions && (
                    <td className="ui-dt-act">
                      <ActionMenu
                        label={p.actionsLabel?.(row) ?? "Thao tác"}
                        items={p.rowActions(row)}
                        disabled={locked}
                      />
                    </td>
                  )}
                </tr>
              );
            })}
            {padBottom > 0 && (
              <tr className="ui-dt-pad" aria-hidden="true">
                <td colSpan={cols} style={{ height: padBottom }} />
              </tr>
            )}
          </tbody>
          {hasFooter && (
            <tfoot>
              <tr>
                {sel && <td data-ph="hide" />}
                {/* Điện thoại: dòng tổng thành một thẻ; ô cột tiêu đề (thường "Tổng") đứng đầu, ô khác "nhãn · giá trị". */}
                {p.columns.map((c) => (
                  <td
                    key={c.key}
                    className={rightAligned(c) ? "ui-dt-r" : undefined}
                    data-ph={c.footer === undefined ? "hide" : c.key === titleKey ? "title" : "row"}
                    data-label={c.key !== titleKey && typeof c.header === "string" ? c.header : undefined}
                  >
                    {c.footer}
                  </td>
                ))}
                {p.rowActions && <td data-ph="hide" />}
              </tr>
            </tfoot>
          )}
        </table>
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
    <div className="ui-dt-more">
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
    <div className="ui-dt-wrap" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="ui-dt-sk" aria-hidden="true">
        {Array.from({ length: SKELETON_ROWS }, (_, r) => (
          <div
            className="ui-dt-skrow"
            key={r}
            style={{ gridTemplateColumns: `repeat(${String(cols)}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }, (_, c) => (
              <span className="ui-sk" key={c} style={{ width: `${String(40 + ((r * 3 + c * 7) % 5) * 12)}%` }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
