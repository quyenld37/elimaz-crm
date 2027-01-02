// Danh sách "Cần hoàn khách": mọi khoản shop còn nợ tiền khách, gom từ mọi đơn.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { countRefundObligations, listRefundObligations, type RefundObligation } from "../../api";
import { unwrap } from "../../app/errors";
import { useNow } from "../../app/useNow";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  Money,
  PERM,
  PageHeader,
  PickAll,
  ListPager,
  StatusBadge,
  formatCount,
  listTime,
  usePerms,
  usePickedCursors,
  vnMidnight,
  type Hue,
  keptState,
} from "../../shared/khung";
import { useIsMobile } from "@/hooks/use-mobile";
import { ListBody } from "./ListBody";
import { AccountLine } from "./RefundAccount";
import { BulkPayBar } from "./RefundBulk";
import { DebtButtons } from "./RefundDebt";
import { DEBT_REFRESH, debtKey } from "./refundKeys";
import { DEBT_REASON, DEBT_STATUS, remaining, waiveText, type DebtStatus } from "./refundRules";

const STATUSES: readonly DebtStatus[] = ["open", "paid", "waived"];
const HUE: Record<DebtStatus, Hue> = { open: "orange", paid: "green", waived: "gray" };

const useKeptSize = keptState("50");

export function RefundList() {
  const [sp, setSp] = useSearchParams();
  const phone = useIsMobile();
  const today = vnMidnight(useNow(), 0);
  const status = STATUSES.find((s) => s === sp.get("tt")) ?? "open";
  const [size, setSize] = useKeptSize();
  const { can } = usePerms();
  const pages = usePickedCursors({ status, size });
  const query = { status, limit: Number(size), ...(pages.cursor === undefined ? {} : { cursor: pages.cursor }) };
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
  // Chọn nhiều để ghi đã trả: chỉ người có quyền ghi hoàn tiền, chỉ khoản đang mở của trang đang xem.
  const pickable = can(PERM.refundRecord) && status === "open" && !list.isPlaceholderData;
  const chosen = pickable ? rows.filter((d) => d.status === "open" && pages.picked.has(d.id)) : [];
  const pick: Pick | undefined = pickable
    ? {
        picked: pages.picked,
        toggle: pages.toggle,
        all: (on) => {
          pages.pick(new Set(on ? rows.map((d) => d.id) : []));
        },
      }
    : undefined;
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
        <ListBody
          list={list}
          empty={rows.length === 0}
          what="khoản cần hoàn khách"
          title={status === "open" ? "Không còn khoản nào cần hoàn" : "Chưa có khoản nào"}
          text="Máy tự ghi khoản cần hoàn khi đơn hủy, giảm tiền, giao hỏng hoặc khách trả hàng."
        >
          {phone ? (
            <ul className="divide-y">
              {rows.map((d) => (
                <PhoneRow key={d.id} d={d} today={today} pick={pick} />
              ))}
            </ul>
          ) : (
            <DesktopTable rows={rows} today={today} pick={pick} />
          )}
        </ListBody>
        <ListPager list={list} pages={pages} size={size} onSize={setSize} />
      </Card>
      {chosen.length > 0 && <BulkPayBar chosen={chosen} onPicked={pages.pick} />}
    </div>
  );
}

/** Ô tích của danh sách; undefined: người xem không được ghi hoàn tiền, không có cột tích. */
interface Pick {
  picked: ReadonlySet<string>;
  toggle: (id: string, on: boolean) => void;
  all: (on: boolean) => void;
}

function Tick({ d, pick }: { d: RefundObligation; pick: Pick }) {
  return (
    <Checkbox
      aria-label={`Chọn khoản của đơn ${d.orderCode ?? ""}`}
      checked={pick.picked.has(d.id)}
      onCheckedChange={(v) => {
        pick.toggle(d.id, v === true);
      }}
    />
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

function DesktopTable({
  rows,
  today,
  pick,
}: {
  rows: readonly RefundObligation[];
  today: number;
  pick: Pick | undefined;
}) {
  const head = "text-small font-semibold text-foreground-mid";
  const cell = "py-2.5 whitespace-normal";
  return (
    <Table className="min-w-283 table-fixed">
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="hover:bg-transparent">
          {pick !== undefined && (
            <TableHead className="w-11 pl-4">
              <PickAll
                picked={rows.filter((d) => pick.picked.has(d.id)).length}
                total={rows.length}
                onPickAll={pick.all}
              />
            </TableHead>
          )}
          <TableHead className={cn(head, "w-30 pl-4")}>ID đơn</TableHead>
          <TableHead className={cn(head, "w-20")}>Ngày ghi</TableHead>
          <TableHead className={head}>Lý do</TableHead>
          <TableHead className={cn(head, "w-78")}>Tài khoản nhận hoàn</TableHead>
          <TableHead className={cn(head, "w-36 text-right")}>Số tiền</TableHead>
          <TableHead className={cn(head, "w-68 pl-6")}>Trạng thái</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((d) => (
          <TableRow key={d.id} className={cn(pick?.picked.has(d.id) === true && "bg-primary-soft")}>
            {pick !== undefined && (
              <TableCell className={cn(cell, "pl-4")}>
                <Tick d={d} pick={pick} />
              </TableCell>
            )}
            <TableCell className={cn(cell, "pl-4")}>
              <OrderLink d={d} />
            </TableCell>
            <TableCell className={cn(cell, "text-muted-foreground tabular-nums")}>
              {listTime(d.createdAt, today)}
            </TableCell>
            <TableCell className={cell}>
              <Why d={d} />
            </TableCell>
            <TableCell className={cell}>
              <AccountLine d={d} />
            </TableCell>
            <TableCell className={cn(cell, "text-right")}>
              <Money value={shown(d)} className="font-semibold" />
              {d.paidAmount > 0 && d.status !== "paid" && (
                <div className="text-xs text-foreground-mid">
                  Đã hoàn <Money value={d.paidAmount} />
                </div>
              )}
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

function PhoneRow({ d, today, pick }: { d: RefundObligation; today: number; pick: Pick | undefined }) {
  return (
    <li className={cn("flex flex-col gap-2.5 p-3", pick?.picked.has(d.id) === true && "bg-primary-soft")}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2.5">
          {pick !== undefined && <Tick d={d} pick={pick} />}
          <OrderLink d={d} />
          <span className="text-xs text-muted-foreground"> · {listTime(d.createdAt, today)}</span>
        </span>
        <StatusBadge hue={HUE[d.status]}>{DEBT_STATUS[d.status]}</StatusBadge>
      </div>
      <div className="flex items-start justify-between gap-3">
        <Why d={d} />
        <Money value={shown(d)} className="shrink-0 font-semibold" />
      </div>
      <AccountLine d={d} />
      <DebtButtons d={d} />
    </li>
  );
}
