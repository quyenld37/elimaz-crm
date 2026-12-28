// Danh sách "Cần hoàn khách": mọi khoản shop còn nợ tiền khách, gom từ mọi đơn.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { countRefundObligations, listRefundObligations, type RefundObligation } from "../../api";
import { unwrap } from "../../app/errors";
import { useNow } from "../../app/useNow";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Money,
  PageHeader,
  Pager,
  StatusBadge,
  formatCount,
  listTime,
  pageNav,
  pageRange,
  vnMidnight,
  type Hue,
} from "../../shared/khung";
import { useIsMobile } from "@/hooks/use-mobile";
import { DEBT_REFRESH, DebtButtons, debtKey } from "./RefundDebt";
import { DEBT_REASON, DEBT_STATUS, remaining, waiveText, type DebtStatus } from "./refundRules";

const STATUSES: readonly DebtStatus[] = ["open", "paid", "waived"];
const HUE: Record<DebtStatus, Hue> = { open: "orange", paid: "green", waived: "gray" };

export function RefundList() {
  const [sp, setSp] = useSearchParams();
  const phone = useIsMobile();
  const today = vnMidnight(useNow(), 0);
  const status = STATUSES.find((s) => s === sp.get("tt")) ?? "open";
  const [size, setSize] = useState<string>("50");
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const key = `${status}/${size}`;
  const cursors = at.key === key ? at.cursors : [];
  const cursor = cursors.at(-1);
  const query = { status, limit: Number(size), ...(cursor === undefined ? {} : { cursor }) };
  const list = useQuery({
    queryKey: debtKey("list", query),
    placeholderData: keepPreviousData,
    refetchInterval: DEBT_REFRESH,
    queryFn: () => unwrap(listRefundObligations({ query })),
  });
  const counts = useQuery({
    queryKey: debtKey("counts"),
    refetchInterval: DEBT_REFRESH,
    queryFn: () => unwrap(countRefundObligations()),
  });
  const rows = list.data?.items ?? [];
  const next = list.isPlaceholderData ? undefined : list.data?.nextCursor;
  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Cần hoàn khách"
        sub={
          counts.data !== undefined && (
            <>
              {formatCount(counts.data.open)} khoản, còn phải hoàn <Money value={counts.data.openRemaining} />
            </>
          )
        }
      />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <div className="flex shrink-0 border-b p-3">
          <Select
            value={status}
            onValueChange={(v) => {
              setSp(v === "open" ? {} : { tt: v }, { replace: true });
            }}
          >
            <SelectTrigger aria-label="Trạng thái" className="data-[size=default]:h-9 max-md:w-full md:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {DEBT_STATUS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible">
          {list.data === undefined && list.isError ? (
            <ErrorBlock error={list.error} what="khoản cần hoàn khách" onRetry={() => void list.refetch()} />
          ) : list.data === undefined ? (
            <div className="p-4">
              <LoadingLines />
            </div>
          ) : rows.length === 0 ? (
            <EmptyBlock
              title={status === "open" ? "Không còn khoản nào cần hoàn" : "Chưa có khoản nào"}
              text="Máy tự ghi khoản cần hoàn khi đơn hủy, giảm tiền, giao hỏng hoặc khách trả hàng."
            />
          ) : (
            <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
              {phone ? (
                <ul className="divide-y">
                  {rows.map((d) => (
                    <PhoneRow key={d.id} d={d} today={today} />
                  ))}
                </ul>
              ) : (
                <DesktopTable rows={rows} today={today} />
              )}
            </div>
          )}
        </div>
        {rows.length > 0 && (
          <Pager
            {...pageRange(cursors.length, size, rows.length)}
            size={size}
            onSize={setSize}
            {...pageNav(cursors, next, (c) => {
              setAt({ key, cursors: c });
            })}
          />
        )}
      </Card>
    </div>
  );
}

function OrderLink({ d }: { d: RefundObligation }) {
  return (
    <Link
      to={`/don?ky=all&don=${encodeURIComponent(d.orderId)}`}
      className="font-semibold text-primary-strong tabular-nums hover:underline"
    >
      {d.orderCode}
    </Link>
  );
}

const shown = (d: RefundObligation) => (d.status === "open" ? remaining(d) : d.amount);

function Why({ d }: { d: RefundObligation }) {
  return (
    <div className="min-w-0">
      {DEBT_REASON[d.source]}
      {d.status === "waived" && (
        <div className="line-clamp-2 text-xs text-muted-foreground">Không hoàn: {waiveText(d.waiveReason)}</div>
      )}
    </div>
  );
}

function DesktopTable({ rows, today }: { rows: readonly RefundObligation[]; today: number }) {
  const head = "text-small font-semibold text-foreground-mid";
  const cell = "py-2.5 whitespace-normal";
  return (
    <Table className="min-w-200 table-fixed">
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(head, "w-32 pl-4")}>ID đơn</TableHead>
          <TableHead className={cn(head, "w-32")}>Ngày ghi</TableHead>
          <TableHead className={head}>Lý do</TableHead>
          <TableHead className={cn(head, "w-32 text-right")}>Đã hoàn</TableHead>
          <TableHead className={cn(head, "w-36 text-right")}>Số tiền</TableHead>
          <TableHead className={cn(head, "w-72 pl-6")}>Trạng thái</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((d) => (
          <TableRow key={d.id}>
            <TableCell className={cn(cell, "pl-4")}>
              <OrderLink d={d} />
            </TableCell>
            <TableCell className={cn(cell, "text-muted-foreground tabular-nums")}>
              {listTime(d.createdAt, today)}
            </TableCell>
            <TableCell className={cell}>
              <Why d={d} />
            </TableCell>
            <TableCell className={cn(cell, "text-right")}>
              {d.paidAmount > 0 && <Money value={d.paidAmount} />}
            </TableCell>
            <TableCell className={cn(cell, "text-right font-semibold")}>
              <Money value={shown(d)} />
            </TableCell>
            <TableCell className={cn(cell, "pl-6")}>
              {d.status === "open" ? (
                <DebtButtons d={d} />
              ) : (
                <StatusBadge hue={HUE[d.status]}>{DEBT_STATUS[d.status]}</StatusBadge>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function PhoneRow({ d, today }: { d: RefundObligation; today: number }) {
  return (
    <li className="flex flex-col gap-2.5 p-3">
      <div className="flex items-center justify-between gap-2">
        <span>
          <OrderLink d={d} />
          <span className="text-xs text-muted-foreground"> · {listTime(d.createdAt, today)}</span>
        </span>
        <StatusBadge hue={HUE[d.status]}>{DEBT_STATUS[d.status]}</StatusBadge>
      </div>
      <div className="flex items-start justify-between gap-3">
        <Why d={d} />
        <Money value={shown(d)} className="shrink-0 font-semibold" />
      </div>
      <DebtButtons d={d} />
    </li>
  );
}
