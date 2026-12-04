// Khung chung của ba danh sách COD (bảng kê, lệch đối soát, quá hạn): đọc theo trang bằng con trỏ, dựng bằng DataTable
// của src/ui (đang tải, lỗi API không vẽ như rỗng, rỗng, "Tải thêm"). Còn nextCursor thì chưa coi là hết.
import { useInfiniteQuery, type QueryKey } from "@tanstack/react-query";
import { errorMessage } from "../../app/errors";
import { DataTable, Notice, type DataColumn } from "../../ui";
import { PAGE } from "./codRules";

interface Page<T> {
  items: T[];
  nextCursor?: string;
}

/** Danh sách theo trang của key; fetch nhận limit và con trỏ (trang đầu: không có). */
export function usePaged<T>(key: QueryKey, fetch: (q: { limit: number; cursor?: string }) => Promise<Page<T>>) {
  const list = useInfiniteQuery({
    queryKey: key,
    initialPageParam: "",
    getNextPageParam: (last: Page<T>) => last.nextCursor,
    queryFn: ({ pageParam }) => fetch(pageParam === "" ? { limit: PAGE } : { limit: PAGE, cursor: pageParam }),
  });
  return { list, rows: list.data?.pages.flatMap((p) => p.items) ?? [] };
}

export interface PagedTableProps<T> {
  paged: ReturnType<typeof usePaged<T>>;
  caption: string;
  columns: readonly DataColumn<T>[];
  rowKey: (row: T) => string;
  /** Tiêu đề và câu của trạng thái rỗng. */
  emptyTitle: string;
  emptyText: string;
  /** Danh từ ghi cạnh số dòng đã tải ("đơn", "bảng kê mới nhất"). */
  noun: string;
  /** Rỗng vì đang lọc (khác rỗng thật): câu và nút "Xem tất cả". */
  filtered?: { text: string; onClear: () => void };
}

export function PagedTable<T>({
  paged,
  caption,
  columns,
  rowKey,
  emptyTitle,
  emptyText,
  noun,
  filtered,
}: PagedTableProps<T>) {
  const { list, rows } = paged;
  const failed = list.isError && list.data === undefined;
  // Lỗi khi tải trang sau: giữ bảng đã có và nói rõ (không để nút "Tải thêm" quay lại như chưa có gì xảy ra).
  const moreFailed = list.isFetchNextPageError;
  return (
    <>
      {moreFailed && (
        <Notice
          tone="err"
          title="Không tải thêm được."
          action={{
            label: "Thử lại",
            onClick: () => {
              void list.fetchNextPage();
            },
          }}
        >
          {errorMessage(list.error)}
        </Notice>
      )}
      <DataTable
        caption={caption}
        columns={columns}
        rows={list.isPending || failed ? undefined : rows}
        rowKey={rowKey}
        loading={list.isPending}
        loadingLabel="Đang tải"
        error={failed ? list.error : undefined}
        onRetry={() => {
          void list.refetch();
        }}
        empty={{ title: emptyTitle, text: emptyText }}
        {...(filtered === undefined
          ? {}
          : { filtered: true, filteredText: filtered.text, onClearFilters: filtered.onClear })}
        more={{
          shown: rows.length,
          hasMore: list.hasNextPage,
          noun,
          step: PAGE,
          loading: list.isFetchingNextPage,
          onMore: () => {
            void list.fetchNextPage();
          },
        }}
      />
    </>
  );
}
