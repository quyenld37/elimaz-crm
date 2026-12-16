// Khung chung của năm danh sách giao hàng (ux-2911 G1: bỏ hàng thẻ chuyển danh sách, chuyển bằng menu con Giao hàng; một
// dòng tóm tắt dưới tiêu đề) và phần bảng theo trang dùng chung.
import type { InfiniteData, UseInfiniteQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { PageHeader, Stack, type DataTableProps } from "../../ui";
import { errorMessage } from "../../app/errors";
import { OPS_GUIDE } from "./guide";

/**
 * Khung chung của trang (G1): đường dẫn, tiêu đề, một dòng tóm tắt (meta của PageHeader, cách tiêu đề 8px). Chuyển giữa
 * các danh sách bằng menu con Giao hàng. Đầu trang → nội dung cách 24px; thanh lọc, báo, bảng cách nhau 16px.
 */
export function OpsFrame(props: { title: string; meta: string; children: ReactNode }) {
  return (
    <div className="ops">
      <Stack gap="lg">
        <PageHeader
          guide={OPS_GUIDE}
          title={props.title}
          crumbs={[{ label: "Giao hàng" }, { label: props.title }]}
          meta={props.meta}
        />
        <Stack gap="md">{props.children}</Stack>
      </Stack>
    </div>
  );
}

type Table<T> = Pick<DataTableProps<T>, "rows" | "loading" | "error" | "onRetry" | "more">;

/**
 * Phần của DataTable lấy từ một danh sách theo trang: dòng đã tải, đang tải lần đầu, lỗi (không vẽ như rỗng; có dữ liệu
 * cũ thì giữ bảng), "Tải thêm" khi còn nextCursor (chưa được coi là hết).
 */
export function pagedTable<P extends { items: unknown[] }>(
  list: UseInfiniteQueryResult<InfiniteData<P>>,
  noun: string,
  rows: readonly P["items"][number][] | undefined = list.data?.pages.flatMap((p) => p.items),
): Table<P["items"][number]> {
  const failed = list.isError && list.data === undefined;
  return {
    rows: failed ? undefined : rows,
    loading: list.isPending,
    error: failed ? list.error : undefined,
    onRetry: () => void list.refetch(),
    more:
      rows === undefined || rows.length === 0
        ? undefined
        : {
            shown: rows.length,
            hasMore: list.hasNextPage,
            noun,
            loading: list.isFetchingNextPage,
            onMore: () => void list.fetchNextPage(),
          },
  };
}

/** Câu lỗi của lần tải lại khi đã có dữ liệu cũ (giữ bảng, báo ở trên). */
export const refreshError = (list: Pick<UseInfiniteQueryResult, "isError" | "data" | "error">): string | null =>
  list.isError && list.data !== undefined ? errorMessage(list.error) : null;
