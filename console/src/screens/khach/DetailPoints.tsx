// Tab Sổ điểm của một khách (docs/plan/tich-diem.md, việc 3): mỗi lần cộng, trừ là một dòng, mới nhất ở trên.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { Coins } from "lucide-react";
import type { Customer } from "../../api";
import { useIsMobile } from "@/hooks/use-mobile";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { orderLink } from "../../shared/newOrder";
import { pointEntriesQuery, type PointEntry } from "../../shared/loyalty";
import {
  EmptyBlock,
  ErrorBlock,
  ListPager,
  LoadingLines,
  formatCount,
  formatDateTime,
  useCursors,
  usePerms,
} from "../../shared/khung";
import { reasonText, shortText, signed } from "./pointRules";

const HEAD = "text-small font-semibold text-foreground-mid";

export function DetailPoints({ c }: { c: Customer }) {
  const phone = useIsMobile();
  const seeOrders = usePerms().can("order.read");
  const [size, setSize] = useState<string>("20");
  const filter = { limit: Number(size) };
  const pages = useCursors(filter);
  const list = useQuery({
    ...pointEntriesQuery(c.id, { ...filter, ...pages.page }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.items ?? [];
  return (
    <Card className="gap-0 py-0">
      {list.data === undefined ? (
        list.isError ? (
          <ErrorBlock what="sổ điểm" error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <div className="p-4">
            <LoadingLines n={6} />
          </div>
        )
      ) : rows.length === 0 && pages.cursors.length === 0 ? (
        <EmptyBlock icon={Coins} title="Chưa có điểm" text="Đơn giao thành công hoặc tặng điểm tay sẽ hiện ở đây." />
      ) : (
        <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
          {phone ? (
            <ul className="divide-y divide-input">
              {rows.map((e) => (
                <li key={e.id} className="flex flex-col gap-1 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <Reason e={e} />
                    <Delta e={e} className="text-base" />
                  </div>
                  <div className="flex items-end justify-between gap-3 text-xs text-foreground-mid tabular-nums">
                    <span>
                      {formatDateTime(e.createdAt)}
                      {e.orderCode !== undefined && (
                        <>
                          {" · "}
                          <OrderCode e={e} link={seeOrders} />
                        </>
                      )}
                      {e.actorName !== undefined && ` · ${e.actorName}`}
                    </span>
                    <span>Số dư {formatCount(e.balance)}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Table>
              <TableHeader className="bg-muted">
                <TableRow className="hover:bg-transparent">
                  <TableHead className={cn(HEAD, "pl-4")}>Thời gian</TableHead>
                  <TableHead className={HEAD}>Lý do</TableHead>
                  <TableHead className={HEAD}>Đơn hàng</TableHead>
                  <TableHead className={cn(HEAD, "text-right")}>Cộng/Trừ</TableHead>
                  <TableHead className={cn(HEAD, "text-right")}>Số dư</TableHead>
                  <TableHead className={cn(HEAD, "pr-4")}>Người làm</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((e) => (
                  <TableRow key={e.id} className="hover:bg-transparent">
                    <TableCell className="py-3 pl-4 tabular-nums">{formatDateTime(e.createdAt)}</TableCell>
                    <TableCell className="w-full whitespace-normal">
                      <Reason e={e} />
                    </TableCell>
                    <TableCell>
                      {e.orderCode === undefined ? (
                        <span className="text-foreground-mid">–</span>
                      ) : (
                        <OrderCode e={e} link={seeOrders} />
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Delta e={e} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(e.balance)}</TableCell>
                    <TableCell className="max-w-40 truncate pr-4">
                      {e.actorName ?? <span className="text-foreground-mid">Máy tự ghi</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}
      <ListPager list={list} pages={pages} size={size} onSize={setSize} />
    </Card>
  );
}

function Reason({ e }: { e: PointEntry }) {
  const short = shortText(e);
  return (
    <div className="min-w-0">
      <div className="font-medium">{reasonText(e)}</div>
      {e.reason !== undefined && <div className="text-xs break-words text-foreground-mid">{e.reason}</div>}
      {short !== null && <div className="text-xs text-st-red-fg tabular-nums">{short}</div>}
    </div>
  );
}

const Delta = ({ e, className }: { e: PointEntry; className?: string }) => (
  <span className={cn("font-semibold whitespace-nowrap tabular-nums", e.points < 0 && "text-st-red-fg", className)}>
    {signed(e.points)}
  </span>
);

/** Thiếu quyền xem đơn thì chỉ hiện mã. */
function OrderCode({ e, link }: { e: PointEntry; link: boolean }) {
  if (e.orderId === undefined || !link) return <span className="tabular-nums">{e.orderCode}</span>;
  return (
    <Link {...orderLink(e.orderId)} className="font-semibold text-primary-strong tabular-nums hover:underline">
      {e.orderCode}
    </Link>
  );
}
