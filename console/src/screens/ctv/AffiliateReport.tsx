// Báo cáo CTV /ctv/bao-cao (plan docs/plan/ctv.md việc 7): biểu đồ số đơn theo ngày và bảng từng CTV. Kỳ và cách xếp nằm
// trên đường link; bấm một CTV mở hồ sơ tại chỗ (?ctv=…).
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, ChartColumn } from "lucide-react";
import { getAffiliateReport, type AffiliateReportRow } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableBody, TableCell, TableFooter, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  ColumnMenu,
  ColumnTable,
  EmptyBlock,
  ListPending,
  LockedItems,
  Money,
  PageHeader,
  PeriodPicker,
  addDays,
  columnHeads,
  formatCount,
  parsePeriod,
  patchParams,
  periodError,
  presetPeriod,
  useColumns,
  vnMoment,
  vnToday,
  writePeriod,
  type ColumnSpec,
} from "../../shared/khung";
import { AffiliateFromLink } from "./AffiliateDialog";
import { CtvLink } from "./ledgerLinks";
import { ReportChart } from "./ReportChart";
import {
  NUMBER_FIELDS,
  fillDays,
  nextSort,
  orderRateText,
  sortRows,
  totalsOf,
  type NumberField,
  type Sort,
  type SortField,
  type Totals,
} from "./reportRules";

const TEXT: Readonly<Record<SortField, string>> = {
  name: "CTV",
  clicks: "Lượt bấm",
  orders: "Đơn",
  rate: "Tỷ lệ ra đơn",
  returningOrders: "Đơn khách cũ",
  cancelledOrders: "Hủy",
  deliveredAmount: "Doanh thu đã giao",
  estimated: "Dự kiến",
  pending: "Chờ duyệt",
  approved: "Được duyệt",
  paid: "Đã trả",
};
const COLUMNS: readonly ColumnSpec<SortField>[] = [
  { id: "name", label: TEXT.name, width: 172, flex: true, locked: true, pin: "start" },
  { id: "clicks", label: TEXT.clicks, width: 88 },
  { id: "orders", label: TEXT.orders, width: 76 },
  { id: "rate", label: TEXT.rate, width: 96 },
  { id: "returningOrders", label: TEXT.returningOrders, width: 100 },
  { id: "cancelledOrders", label: TEXT.cancelledOrders, width: 76 },
  { id: "deliveredAmount", label: TEXT.deliveredAmount, width: 130 },
  { id: "estimated", label: TEXT.estimated, width: 114 },
  { id: "pending", label: TEXT.pending, width: 114 },
  { id: "approved", label: TEXT.approved, width: 118 },
  { id: "paid", label: TEXT.paid, width: 114 },
];
const MONEY: ReadonlySet<NumberField> = new Set(["deliveredAmount", "estimated", "pending", "approved", "paid"]);
const FIELDS: readonly SortField[] = ["name", "rate", ...NUMBER_FIELDS];
/** Máy chủ trả nhiều nhất chừng này CTV. */
const MOST = 500;

const ALIGN: Partial<Record<SortField, string>> = {
  name: "pl-4",
  ...Object.fromEntries(FIELDS.filter((f) => f !== "name").map((f) => [f, "text-right"])),
  paid: "pr-4 text-right",
};

function Value({ id, r }: { id: Exclude<SortField, "name">; r: Totals }) {
  if (id === "rate") return <span className="tabular-nums">{orderRateText(r)}</span>;
  if (MONEY.has(id)) return <Money value={r[id]} />;
  return <span className="tabular-nums">{formatCount(r[id])}</span>;
}

/** Kỳ (?ky=…&tu=…&den=…, mặc định 30 ngày) và cách xếp (?xep=orders.desc) trên đường link. */
function useReportLink() {
  const [sp, setSp] = useSearchParams();
  const today = vnToday(new Date());
  const period = sp.has("ky") ? parsePeriod(sp, today) : presetPeriod("30d", today);
  const [by, dir] = (sp.get("xep") ?? "").split(".");
  const field = FIELDS.find((f) => f === by);
  const sort: Sort =
    field === undefined ? { by: "deliveredAmount", dir: "desc" } : { by: field, dir: dir === "asc" ? "asc" : "desc" };
  return {
    today,
    period,
    sort,
    setPeriod: (p: typeof period) => {
      setSp((prev) => {
        const next = new URLSearchParams(prev);
        writePeriod(next, p);
        return next;
      });
    },
    clearPeriod: () => {
      setSp((prev) => patchParams(prev, { ky: "", tu: "", den: "" }));
    },
    setSort: (s: Sort) => {
      setSp((prev) => patchParams(prev, { xep: `${s.by}.${s.dir}` }), { replace: true });
    },
  };
}

export function AffiliateReport() {
  const link = useReportLink();
  const { period, today } = link;
  const phone = useIsMobile();
  const columns = useColumns("crm.ctv.bao-cao.cot", COLUMNS);
  const bad = periodError(period, today);
  const report = useQuery({
    queryKey: queryKey("affiliate", "report", { from: period.from, to: period.to }),
    enabled: bad === null,
    queryFn: () =>
      unwrap(
        getAffiliateReport({
          query: {
            from: vnMoment(period.from, "00:00") ?? "",
            to: vnMoment(addDays(period.to, 1), "00:00") ?? "",
          },
        }),
      ),
  });
  const rows = report.data?.byAffiliate ?? [];

  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:px-6 md:pt-5">
      <PageHeader title="Báo cáo CTV" actions={<LockedItems items={["Xuất dữ liệu"]} />} />
      <div className="flex flex-wrap items-center gap-2">
        <PeriodPicker period={period} today={today} onPick={link.setPeriod} onClear={link.clearPeriod} />
        {!phone && (
          <div className="ml-auto">
            <ColumnMenu c={columns} />
          </div>
        )}
      </div>
      {bad !== null ? (
        <Card className="py-0">
          <EmptyBlock icon={CalendarDays} title={bad} />
        </Card>
      ) : report.data === undefined ? (
        <Card className="py-0">
          <ListPending list={report} what="báo cáo CTV" />
        </Card>
      ) : rows.length === 0 ? (
        <Card className="py-0">
          <EmptyBlock icon={ChartColumn} title="Chưa có lượt bấm hay đơn nào qua CTV trong khoảng ngày này" />
        </Card>
      ) : (
        <>
          {report.data.byDay.some((d) => d.orders > 0) && (
            <ReportChart days={fillDays(report.data.byDay, period.from, period.to)} today={today} />
          )}
          {phone ? (
            <PhoneList rows={rows} sort={link.sort} onSort={link.setSort} />
          ) : (
            <Card className="min-w-0 gap-0 overflow-hidden py-0">
              <div className="max-h-[75svh] overflow-auto [&_[data-slot=table-container]]:overflow-visible">
                <ColumnTable
                  measure={columns.measure}
                  width={columns.total}
                  head={columnHeads(columns.shown, ALIGN, (col) => (
                    <SortHead id={col.id} sort={link.sort} onSort={link.setSort} />
                  ))}
                >
                  <TableBody>
                    {sortRows(rows, link.sort).map((r) => (
                      <TableRow key={r.affiliateId} className="border-0 bg-card transition-none hover:bg-muted">
                        {columns.shown.map((col) => (
                          <TableCell
                            key={col.id}
                            style={col.style}
                            className={cn("border-b py-2 align-middle", ALIGN[col.id], col.className)}
                          >
                            {col.id === "name" ? (
                              <CtvLink id={r.affiliateId} name={r.fullName} code={r.code} />
                            ) : (
                              <Value id={col.id} r={r} />
                            )}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter className="sticky bottom-0 z-10">
                    <TableRow className="border-0 bg-muted hover:bg-muted">
                      {columns.shown.map((col) => (
                        <TableCell
                          key={col.id}
                          style={col.style}
                          className={cn("border-t border-input py-3 font-semibold", ALIGN[col.id], col.className)}
                        >
                          {col.id === "name" ? <TotalName n={rows.length} /> : <Value id={col.id} r={totalsOf(rows)} />}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableFooter>
                </ColumnTable>
              </div>
            </Card>
          )}
          {rows.length >= MOST && (
            <p className="text-foreground-mid">Chỉ hiện {formatCount(MOST)} CTV có doanh thu cao nhất.</p>
          )}
          <Notes />
        </>
      )}
      <AffiliateFromLink />
    </div>
  );
}

const TotalName = ({ n }: { n: number }) => <>Tổng {formatCount(n)} CTV</>;

function SortHead({ id, sort, onSort }: { id: SortField; sort: Sort; onSort: (s: Sort) => void }) {
  const active = sort.by === id;
  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  const now = !active ? "" : sort.dir === "asc" ? ", đang xếp tăng dần" : ", đang xếp giảm dần";
  return (
    <Button
      variant="ghost"
      aria-label={`Xếp theo ${TEXT[id]}${now}`}
      className={cn(
        "-mx-2 h-auto min-h-8 gap-1 px-2 py-1 text-small font-semibold whitespace-normal text-foreground-mid",
        id === "name" ? "text-left" : "text-right",
        active && "text-foreground",
      )}
      onClick={() => {
        onSort(nextSort(sort, id));
      }}
    >
      {TEXT[id]}
      <Icon className={cn("size-3.5", !active && "text-muted-foreground")} aria-hidden />
    </Button>
  );
}

const PHONE_FIELDS = ["clicks", "orders", "rate", "returningOrders", "cancelledOrders"] as const;
const PHONE_MONEY = ["estimated", "pending", "approved", "paid"] as const;

/** Doanh thu ở góc phải thẻ điện thoại. */
function Delivered({ value }: { value: number }) {
  return (
    <div className="shrink-0 text-right">
      <Money value={value} className="text-base font-semibold" />
      <div className="text-xs font-normal text-foreground-mid">{TEXT.deliveredAmount}</div>
    </div>
  );
}

/** Các số của một CTV (hay dòng tổng) trên thẻ điện thoại: số đếm ở trên, tiền hoa hồng ở dưới. */
function Numbers({ r }: { r: Totals }) {
  return (
    <>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {PHONE_FIELDS.map((id) => (
          <div key={id} className="flex items-baseline justify-between gap-2">
            <dt className="text-xs text-foreground-mid">{TEXT[id]}</dt>
            <dd>
              <Value id={id} r={r} />
            </dd>
          </div>
        ))}
      </dl>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 border-t pt-2">
        {PHONE_MONEY.map((id) => (
          <div key={id}>
            <dt className="text-xs text-foreground-mid">{TEXT[id]}</dt>
            <dd>
              <Value id={id} r={r} />
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function PhoneList({
  rows,
  sort,
  onSort,
}: {
  rows: readonly AffiliateReportRow[];
  sort: Sort;
  onSort: (s: Sort) => void;
}) {
  const total = totalsOf(rows);
  return (
    <Card className="gap-0 py-0">
      <div className="flex gap-2 border-b p-3">
        <Select
          value={sort.by}
          onValueChange={(v) => {
            const by = FIELDS.find((f) => f === v);
            if (by !== undefined && by !== sort.by) onSort(nextSort(sort, by));
          }}
        >
          <SelectTrigger aria-label="Xếp theo" className="h-11! min-w-0 flex-1">
            <span className="flex gap-1">
              <span className="text-foreground-mid">Xếp theo:</span> <SelectValue placeholder="Chọn cột" />
            </span>
          </SelectTrigger>
          <SelectContent>
            {COLUMNS.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          className="h-11 w-11 shrink-0"
          aria-label={sort.dir === "asc" ? "Đang xếp tăng dần, bấm để đảo" : "Đang xếp giảm dần, bấm để đảo"}
          onClick={() => {
            onSort(nextSort(sort, sort.by));
          }}
        >
          {sort.dir === "asc" ? <ArrowUp /> : <ArrowDown />}
        </Button>
      </div>
      <ul className="divide-y divide-input">
        {sortRows(rows, sort).map((r) => (
          <li key={r.affiliateId} className="flex flex-col gap-2 p-3">
            <div className="flex items-start justify-between gap-3">
              <CtvLink id={r.affiliateId} name={r.fullName} code={r.code} />
              <Delivered value={r.deliveredAmount} />
            </div>
            <Numbers r={r} />
          </li>
        ))}
        <li className="flex flex-col gap-2 rounded-b-xl bg-muted p-3">
          <div className="flex items-start justify-between gap-3 font-semibold">
            <TotalName n={rows.length} />
            <Delivered value={total.deliveredAmount} />
          </div>
          <Numbers r={total} />
        </li>
      </ul>
    </Card>
  );
}

function Notes() {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-foreground-mid">
      <li>Tính theo ngày đơn được ghi cho CTV. Đơn bị loại (tự mua, không tính) không có trong bảng.</li>
      <li>Hủy gồm đơn đã hủy và đơn hãng hoàn về. Khách nhận rồi mới trả hàng thì không đếm ở cột này.</li>
      <li>Doanh thu đã giao chưa trừ hàng khách trả một phần, hay trả hết sau khi đã chi hoa hồng.</li>
      <li>Tỷ lệ ra đơn = Đơn / Lượt bấm. Đơn gõ mã, đặt hộ không có lượt bấm nên tỷ lệ có thể trên 100%.</li>
      <li>
        Dự kiến, Chờ duyệt, Được duyệt, Đã trả là hoa hồng của các đơn trong khoảng này, không phải tiền đã chuyển trong
        khoảng này.
      </li>
    </ul>
  );
}
