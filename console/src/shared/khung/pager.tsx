// Thanh phân trang chung (Task 716, chủ shop 18/12): luôn hiện kể cả khi chỉ một trang, dạng "1–50 / 1.284 đơn ‹ ›",
// chọn 25 / 50 / 100 dòng (mặc định 50), mỗi màn nhớ số dòng trên máy. Không có "Tải thêm". Máy chủ phân trang bằng con
// trỏ và đa số API chưa trả tổng: khi chưa biết tổng thì hiện "1–50 · còn trang sau".
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "cn";
import { formatCount } from "./format";

export const PAGE_SIZES = [25, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 50;

function isPageSize(n: number): n is PageSize {
  return PAGE_SIZES.some((s) => s === n);
}

const storeKey = (screen: string) => `crm.soDong.${screen}`;

function readSize(screen: string): PageSize {
  try {
    const n = Number(window.localStorage.getItem(storeKey(screen)));
    return isPageSize(n) ? n : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

/** Một giá trị nhớ trên máy (localStorage); trình duyệt chặn lưu thì chỉ nhớ trong lần mở này. "" khi chưa có. */
export function useDevicePref(key: string) {
  const [v, setV] = useState(() => {
    try {
      return window.localStorage.getItem(key) ?? "";
    } catch {
      return "";
    }
  });
  const set = (x: string) => {
    setV(x);
    try {
      window.localStorage.setItem(key, x);
    } catch {
      // Trình duyệt chặn lưu: vẫn đổi cho lần xem này.
    }
  };
  return [v, set] as const;
}

/** Số dòng mỗi trang của một màn, nhớ trên máy (localStorage `crm.soDong.<màn>`). */
export function usePageSize(screen: string) {
  const [size, setSize] = useState<PageSize>(() => readSize(screen));
  const set = (n: PageSize) => {
    setSize(n);
    try {
      window.localStorage.setItem(storeKey(screen), String(n));
    } catch {
      // Trình duyệt chặn lưu: vẫn đổi cho lần xem này.
    }
  };
  return [size, set] as const;
}

/** Phân trang bằng con trỏ của một màn: số dòng nhớ trên máy (usePageSize) và các con trỏ của trang đã qua. */
export function useCursorPages(screen: string) {
  const [size, saveSize] = usePageSize(screen);
  const [cursors, setCursors] = useState<string[]>([""]);
  const page = cursors.length - 1;
  const cursor = cursors[page] ?? "";
  const reset = () => {
    setCursors([""]);
  };
  const goTo = (p: number, next: string | undefined) => {
    if (p > page && next !== undefined) setCursors([...cursors, next]);
    else if (p < page) setCursors(cursors.slice(0, p + 1));
  };
  const setSize = (n: PageSize) => {
    saveSize(n);
    reset();
  };
  return {
    size,
    page,
    /** Gộp vào truy vấn danh sách: trang đầu không gửi con trỏ. */
    cursorQuery: cursor === "" ? {} : { cursor },
    reset,
    /** Đổi số dòng thì về trang đầu. */
    setSize,
    /** Sang trang p; tới trang sau cần con trỏ máy chủ trả cho trang đang xem. */
    goTo,
    /**
     * Thuộc tính `pager` của DataTable cho một truy vấn phân trang con trỏ. `total` là số máy chủ đếm (không có thì
     * "đã xem + 1" khi còn trang sau); đang tải trang khác (giữ dữ liệu cũ) thì khóa nút.
     */
    pager: (
      list: { data?: { nextCursor?: string }; isFetching: boolean; isPlaceholderData: boolean },
      rowsOnPage: number,
      total?: number,
    ) => {
      const next = list.data?.nextCursor;
      return {
        page,
        pageSize: size,
        total: total ?? page * size + rowsOnPage + (next === undefined ? 0 : 1),
        hasNext: next !== undefined,
        busy: list.isFetching && list.isPlaceholderData,
        onPage: (p: number) => {
          goTo(p, next);
        },
        onPageSize: setSize,
      };
    },
  };
}

export interface PagerProps {
  /** Trang đang xem, đếm từ 0. */
  page: number;
  pageSize: PageSize;
  /** Số dòng trên trang này. */
  rowsOnPage: number;
  /** Tổng số dòng nếu máy chủ trả; không có thì hiện "còn trang sau". */
  total?: number;
  hasNext: boolean;
  /** Tên một dòng: "đơn", "khách", "sản phẩm". */
  noun: string;
  onPage: (page: number) => void;
  onPageSize: (size: PageSize) => void;
  /** Đang tải trang khác: khóa nút. */
  busy?: boolean;
  /** Không đọc được danh sách: không ghi số dòng. */
  failed?: boolean;
  className?: string;
}

/** Chữ vị trí: "1–50 / 1.284 đơn", "0 đơn", "51–100 đơn · còn trang sau", "Trang 2 · 0 đơn". */
export function rangeText({ page, pageSize, rowsOnPage, total, hasNext, noun }: PagerProps): string {
  if (rowsOnPage === 0) {
    // Trang sau rỗng (hết dữ liệu giữa chừng, trang cuối bị xóa): không ra "51–50".
    const none = total === undefined || total === 0 ? `0 ${noun}` : `0 / ${formatCount(total)} ${noun}`;
    return page === 0 ? none : `Trang ${formatCount(page + 1)} · ${none}`;
  }
  const from = page * pageSize + 1;
  const to = page * pageSize + rowsOnPage;
  const range = `${formatCount(from)}–${formatCount(to)}`;
  if (total !== undefined) return `${range} / ${formatCount(total)} ${noun}`;
  return hasNext ? `${range} ${noun} · còn trang sau` : `${range} ${noun}`;
}

/** Theo màn mẫu: "1–50 / 1.284 đơn" bên trái; số dòng, ‹ trang › bên phải. */
export function Pager(p: PagerProps) {
  const { page, pageSize, total, hasNext, onPage, onPageSize, busy = false, className } = p;
  const pages = total === undefined ? undefined : Math.max(1, Math.ceil(total / pageSize));
  return (
    <div
      data-slot="pager"
      className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground", className)}
    >
      <span className="font-mono whitespace-nowrap tabular-nums" aria-live="polite">
        {p.failed === true ? "Chưa có số liệu" : busy ? "Đang tải…" : rangeText(p)}
      </span>
      <div className="ml-auto flex items-center gap-2">
        <Select
          value={String(pageSize)}
          onValueChange={(v) => {
            const n = Number(v);
            if (isPageSize(n)) onPageSize(n);
          }}
        >
          <SelectTrigger size="sm" className="w-28" aria-label="Số dòng mỗi trang">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZES.map((s) => (
              <SelectItem key={s} value={String(s)}>
                {s} / trang
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Trang trước"
          disabled={busy || page === 0}
          onClick={() => {
            onPage(page - 1);
          }}
        >
          <ChevronLeft />
        </Button>
        <span className="font-mono whitespace-nowrap tabular-nums">
          {pages === undefined ? String(page + 1) : `${String(page + 1)} / ${formatCount(pages)}`}
        </span>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Trang sau"
          disabled={busy || !hasNext}
          onClick={() => {
            onPage(page + 1);
          }}
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
