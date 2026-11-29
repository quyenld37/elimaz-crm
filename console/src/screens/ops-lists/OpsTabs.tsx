// Khung chung của năm danh sách giao hàng (rà UI 29/11 bản 2, mockup man-chinh mục 9): đầu trang + thẻ chuyển giữa các
// danh sách + các nút lọc chọn đoạn. Số đếm của cả shop; "Giữ hàng quá hạn" không có số; "HVC hủy đơn" đếm mọi vận đơn hãng đã hủy (Task 594) (hợp đồng không trả, QĐ-135-c).
import type { InfiniteData, UseInfiniteQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { PageHeader, Tabs, type DataTableProps } from "../../ui";
import { errorMessage } from "../../app/errors";
import { useOpsCounts } from "./opsData";

const TABS = [
  { key: "/ops/callbacks", label: "Cần gọi lại" },
  { key: "/ops/stuck", label: "Đơn kẹt" },
  { key: "/ops/review", label: "Cần xem" },
  { key: "/ops/carrier-cancelled", label: "HVC hủy đơn" },
  { key: "/ops/aged-holds", label: "Giữ hàng quá hạn" },
] as const;

export function OpsTabs() {
  const counts = useOpsCounts().data;
  const nav = useNavigate();
  const here = useLocation().pathname;
  const n: Record<string, number | undefined> = {
    "/ops/callbacks": counts?.callbacksOpen,
    "/ops/stuck": counts?.stuck,
    "/ops/review": counts?.review,
    "/ops/carrier-cancelled": counts?.carrierCancelled,
  };
  return (
    <Tabs
      label="Danh sách vận hành"
      value={TABS.some((t) => t.key === here) ? here : ""}
      onChange={(key) => {
        void nav(key);
      }}
      tabs={TABS.map((t) => {
        const c = n[t.key];
        return c !== undefined && c > 0 ? { ...t, count: c } : { ...t };
      })}
    />
  );
}

/** Khung chung của trang: đường dẫn, tiêu đề, câu dưới tiêu đề, thẻ chuyển danh sách. */
export function OpsFrame(props: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className="ops">
      <PageHeader title={props.title} crumbs={[{ label: "Vận chuyển" }, { label: props.title }]} />
      <p className="sub muted">{props.sub}</p>
      <OpsTabs />
      {props.children}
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
