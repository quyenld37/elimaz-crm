// Phân trang dưới bảng (chủ shop 10/12: bảng dùng Trước / Sau, không "Tải thêm"). Danh sách tải theo con trỏ
// (useInfiniteQuery): mỗi lần máy chủ trả một trang là một trang của bảng; "Sau" tải trang kế khi chưa có, "Trước" quay
// lại trang đã tải (không gọi lại máy chủ).
// shortcut: máy chủ chỉ có con trỏ, nên không nhảy tới trang số N tùy ý; đổi sang offset/tổng số thì thêm ô số trang.
import { useState } from "react";
import { Button } from "../../ui";

/** Phần của useInfiniteQuery mà thanh phân trang cần. */
interface PagedQuery<T> {
  data?: { pages: readonly { items: readonly T[] }[] };
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => Promise<unknown>;
}

export interface Pager<T> {
  /** Dòng của trang đang xem. */
  rows: readonly T[];
  page: number;
  hasPrev: boolean;
  hasNext: boolean;
  loading: boolean;
  prev: () => void;
  next: () => void;
}

export function usePager<T>(list: PagedQuery<T>): Pager<T> {
  const [want, setPage] = useState(0);
  const pages = list.data?.pages ?? [];
  const page = Math.min(want, Math.max(0, pages.length - 1));
  const hasNext = page < pages.length - 1 || list.hasNextPage;
  return {
    rows: pages[page]?.items ?? [],
    page,
    hasPrev: page > 0,
    hasNext,
    loading: list.isFetchingNextPage,
    prev: () => {
      setPage(page - 1);
    },
    next: () => {
      if (page < pages.length - 1) setPage(page + 1);
      else
        void list.fetchNextPage().then(() => {
          setPage(page + 1);
        });
    },
  };
}

/** Thanh dưới bảng: số dòng/ghi chú bên trái, Trước · Trang n · Sau bên phải. Một trang duy nhất thì chỉ còn ghi chú. */
export function PagerBar<T>({ text, pager }: { text: string; pager: Pager<T> }) {
  return (
    <div className="more" role="navigation" aria-label="Phân trang">
      <span>{text}</span>
      {(pager.hasPrev || pager.hasNext) && (
        <span className="pager">
          <Button size="sm" disabled={!pager.hasPrev} onClick={pager.prev}>
            Trước
          </Button>
          <span className="small muted" aria-live="polite">{`Trang ${String(pager.page + 1)}`}</span>
          <Button
            size="sm"
            disabled={!pager.hasNext}
            loading={pager.loading}
            loadingLabel="Đang tải…"
            onClick={pager.next}
          >
            Sau
          </Button>
        </span>
      )}
    </div>
  );
}
