// Chân bảng của hai tab ở /kho/phieu: phân trang theo con trỏ, số dòng trên đường link.
import { Pager, sizeParam } from "../../shared/khung";
import type { Filters, useMovePages } from "./moveFilters";

export function MovePager({
  f,
  pages,
  count,
  list,
}: {
  f: Filters;
  pages: ReturnType<typeof useMovePages>;
  count: number;
  list: { isPlaceholderData: boolean; data: { total: number; nextCursor?: string } | undefined };
}) {
  return (
    <Pager
      {...pages.from(count)}
      total={list.isPlaceholderData ? undefined : list.data?.total}
      size={f.size}
      onSize={(v) => {
        f.set(sizeParam(v));
      }}
      {...pages.nav(list.isPlaceholderData ? undefined : list.data?.nextCursor)}
    />
  );
}
