import type { ReactNode } from "react";
import { cn } from "cn";
import { EmptyBlock, ErrorBlock, LoadingLines } from "../../shared/khung";

/** Thân danh sách: lỗi, đang tải, trống, hay các dòng (mờ đi khi đang đổi trang). */
export function ListBody({
  list,
  empty,
  what,
  title,
  text,
  children,
}: {
  list: { data: unknown; isError: boolean; error: unknown; isPlaceholderData: boolean; refetch: () => unknown };
  empty: boolean;
  what: string;
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible">
      {list.data === undefined && list.isError ? (
        <ErrorBlock error={list.error} what={what} onRetry={() => void list.refetch()} />
      ) : list.data === undefined ? (
        <div className="p-4">
          <LoadingLines />
        </div>
      ) : empty ? (
        <EmptyBlock title={title} text={text} />
      ) : (
        <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
          {children}
        </div>
      )}
    </div>
  );
}
