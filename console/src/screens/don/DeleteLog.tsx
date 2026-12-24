// Màn Lịch sử sửa xóa (plan 7e): các đơn đã xóa, mới nhất trước. Chỉ xem.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { useIsMobile } from "@/hooks/use-mobile";
import { queryKey } from "../../app/queryClient";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  PageHeader,
  Pager,
  SIZES,
  StatusBadge,
  displayPhone,
  formatDateTime,
  pageNav,
} from "../../shared/khung";
import { chipText } from "./labels";
import { orderHue } from "./orderBits";
import { ORDER_TOPIC } from "./orderData";
import { listOrderDeleteLog, type DeletedOrder } from "./pendingApi";

const addressText = (r: DeletedOrder) =>
  [r.shipAddress?.line, r.shipAddress?.wardName, r.shipAddress?.provinceName]
    .filter((x) => x !== undefined && x !== "")
    .join(", ");

function Who({ r }: { r: DeletedOrder }) {
  return (
    <>
      <div>{r.deletedBy?.name ?? "Hệ thống"}</div>
      <div className="text-xs text-muted-foreground">{formatDateTime(r.deletedAt)}</div>
    </>
  );
}

function Customer({ r }: { r: DeletedOrder }) {
  return (
    <>
      <div className="font-medium">{r.customerName}</div>
      {r.shipAddress?.phone !== undefined && (
        <div className="text-small tabular-nums">{displayPhone(r.shipAddress.phone)}</div>
      )}
      <div className="line-clamp-2 text-xs text-muted-foreground">{addressText(r)}</div>
    </>
  );
}

const Status = ({ r }: { r: DeletedOrder }) => <StatusBadge hue={orderHue(r)}>{chipText(r)}</StatusBadge>;

export function DeleteLog() {
  const phone = useIsMobile();
  const [size, setSize] = useState<string>("50");
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const cursors = at.key === size ? at.cursors : [];
  const cursor = cursors.at(-1);
  const query = { limit: Number(size), ...(cursor === undefined ? {} : { cursor }) };
  const list = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "deleted", query),
    placeholderData: keepPreviousData,
    queryFn: () => listOrderDeleteLog(query),
  });
  const rows: readonly DeletedOrder[] = list.data?.items ?? [];
  const nextCursor = list.isPlaceholderData ? undefined : list.data?.nextCursor;
  const head = "text-small font-semibold text-foreground-mid";
  const cell = "py-2.5 align-top whitespace-normal";
  return (
    <div className="flex flex-col gap-3 p-4 md:h-svh md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader title="Lịch sử sửa xóa" />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <div className="min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible">
          {list.data === undefined && list.isError ? (
            <ErrorBlock error={list.error} what="lịch sử sửa xóa" onRetry={() => void list.refetch()} />
          ) : list.data === undefined ? (
            <div className="p-4">
              <LoadingLines />
            </div>
          ) : rows.length === 0 && cursors.length === 0 && nextCursor === undefined ? (
            <EmptyBlock title="Chưa có đơn nào bị xóa" text="Đơn xóa ở Danh sách đơn sẽ hiện ở đây." />
          ) : (
            <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
              {phone ? (
                <ul className="divide-y">
                  {rows.map((r) => (
                    <li key={r.id} className="flex flex-col gap-2 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold tabular-nums">{r.orderCode}</div>
                          <div className="text-small text-st-red-fg">Xóa đơn hàng</div>
                        </div>
                        <Status r={r} />
                      </div>
                      <div>
                        <Customer r={r} />
                      </div>
                      <div className="text-small text-foreground-mid">
                        <Who r={r} />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <Table className="table-fixed">
                  <TableHeader className="sticky top-0 z-10 bg-muted">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className={cn(head, "w-36 pl-4")}>ID đơn hàng</TableHead>
                      <TableHead className={cn(head, "w-48")}>Người thao tác</TableHead>
                      <TableHead className={cn(head, "w-40")}>Hành động</TableHead>
                      <TableHead className={head}>Khách hàng</TableHead>
                      <TableHead className={cn(head, "w-44")}>Trạng thái</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className={cn(cell, "pl-4 font-semibold tabular-nums")}>{r.orderCode}</TableCell>
                        <TableCell className={cell}>
                          <Who r={r} />
                        </TableCell>
                        <TableCell className={cn(cell, "text-st-red-fg")}>Xóa đơn hàng</TableCell>
                        <TableCell className={cell}>
                          <Customer r={r} />
                        </TableCell>
                        <TableCell className={cell}>
                          <Status r={r} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          )}
        </div>
        {(rows.length > 0 || cursors.length > 0) && (
          <Pager
            from={cursors.length * Number(size) + 1}
            to={cursors.length * Number(size) + rows.length}
            total={undefined}
            size={size}
            onSize={(v) => {
              setSize(SIZES.find((s) => s === v) ?? "50");
            }}
            {...pageNav(cursors, nextCursor, (next) => {
              setAt({ key: size, cursors: next });
            })}
          />
        )}
      </Card>
    </div>
  );
}
