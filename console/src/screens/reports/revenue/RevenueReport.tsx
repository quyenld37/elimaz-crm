// Báo cáo Doanh thu → Theo thời gian (plan docs/plan/bao-cao.md việc 2). Số là của máy chủ; dòng Tổng lấy từ máy chủ,
// không cộng dòng.
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { SalesRevenueRow } from "../../../api";
import { LockedItems, Money, type LaterColumn } from "../../../shared/khung";
import { orderReportLink } from "../../../shared/orderReport";
import { dayLabel } from "../format";
import { addDays } from "../period";
import { useRevenueReport } from "../reportsApi";
import { useReportAccess } from "../reportAccess";
import { ReportBody, ReportFrame } from "../ReportFrame";
import { averagePerDay, fillRevenue, moneyOf, shareOfTotal, visibleColumns, type MoneyField } from "../reportRules";
import { CellLink, ReportTable, TwoLine, useReportColumns, type SummaryRow, type TableColumn } from "../ReportTable";
import { useReportFilter } from "../useReportFilter";
import { RevenueChart, type RevenuePoint } from "./RevenueChart";
import { revenueColumns } from "./revenueColumns";

interface Line extends SalesRevenueRow {
  no: number;
}

/** Cột chưa làm đứng sau cột làm được gần nhất trước nó. */
const LATER: LaterColumn[] = [];
let lastBuilt = "";
for (const c of revenueColumns) {
  if (c.later === true) LATER.push({ after: lastBuilt, label: c.label });
  else lastBuilt = c.id;
}

const PERCENT = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 2 });
const percentText = (v: number | null) => (v === null ? "—" : PERCENT.format(v));

const monthLabel = (key: string) => `${key.slice(5)}/${key.slice(0, 4)}`;
const rowLabel = (key: string) => (key.length === 7 ? monthLabel(key) : dayLabel(key));

function amount(value: number) {
  return <Money value={value} {...(value < 0 ? { className: "text-destructive" } : {})} />;
}

/** Ô số; ô Lợi nhuận kèm số dòng hàng chưa có giá vốn. */
function moneyCell(row: SalesRevenueRow, field: MoneyField) {
  const value = moneyOf(row, field) ?? 0;
  const missing = row.missingCost ?? 0;
  if (field !== "profit" || missing === 0) return amount(value);
  return <TwoLine main={amount(value)} sub={`${String(missing)} dòng chưa có giá vốn`} />;
}

const SPECS: readonly TableColumn<Line>[] = revenueColumns
  .filter((c) => c.later !== true)
  .map((c): TableColumn<Line> => {
    const { field } = c;
    if (field !== undefined) return { ...c, align: "right", cell: (row) => moneyCell(row, field) };
    return { ...c, cell: (row) => (c.id === "no" ? row.no : rowLabel(row.key)) };
  });

/** Đơn Thành công theo ngày giao của một ngày (hay một tháng, cắt theo kỳ đang xem). */
function deliveredLink(key: string, from: string, to: string, warehouseId: string): string {
  let [first, last] = [key, key];
  if (key.length === 7) {
    const next = addDays(`${key}-01`, 31).slice(0, 7);
    [first, last] = [`${key}-01`, addDays(`${next}-01`, -1)];
    if (first < from) first = from;
    if (last > to) last = to;
  }
  return orderReportLink({ cols: ["delivered"], basis: "delivered", from: first, to: last, warehouseId });
}

/** Ba dòng đứng yên đầu bảng. */
function summaryRows(total: SalesRevenueRow, periods: number): SummaryRow[] {
  const share = shareOfTotal(total);
  const rows: SummaryRow[] = [
    { key: "total", cells: { time: "Tổng" } },
    { key: "average", cells: { time: "Trung bình" } },
    { key: "share", cells: { time: "Tỷ lệ / Tổng" } },
  ];
  for (const c of revenueColumns) {
    const { field } = c;
    if (field === undefined || c.later === true) continue;
    const [sum, average, of] = rows;
    if (sum === undefined || average === undefined || of === undefined) continue;
    sum.cells[c.id] = moneyCell(total, field);
    average.cells[c.id] = amount(averagePerDay(moneyOf(total, field) ?? 0, periods));
    of.cells[c.id] = percentText(share[field]);
  }
  return rows;
}

function GroupFilter({ group, onChange }: { group: "day" | "month"; onChange: (v: string) => void }) {
  return (
    <Select value={group} onValueChange={onChange}>
      <SelectTrigger className="h-9 w-40 max-w-full" aria-label="Hiển thị">
        <SelectValue placeholder="Chọn cách xem" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="day">Theo ngày</SelectItem>
        <SelectItem value="month">Theo tháng</SelectItem>
      </SelectContent>
    </Select>
  );
}

function Notes({ profit }: { profit: boolean }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-muted-foreground">
      <li>Đơn thành công, Doanh số đã trừ đơn trả hàng, chưa trừ chiết khấu.</li>
      <li>Doanh thu = Đơn thành công − Chiết khấu − Tiêu điểm.</li>
      {profit && <li>Lợi nhuận = Doanh thu − giá vốn của hàng đã xuất kho + Phí trả hàng.</li>}
      <li>
        Đơn đặt gồm đơn ở các trạng thái Mới, Chờ xác nhận, Đã xác nhận, Đang đóng gói, Đã đóng gói, Chờ thu gom, Đang
        chuyển, Thành công, Hết hàng; đã trừ chiết khấu và hàng khách trả theo ngày tạo phiếu trả.
      </li>
    </ul>
  );
}

export function RevenueReport() {
  const f = useReportFilter();
  const access = useReportAccess();
  const group = f.sp.get("theo") === "thang" ? "month" : "day";
  const linked = SPECS.map((s): TableColumn<Line> =>
    s.id !== "time" || !access.can("order.read")
      ? s
      : {
          ...s,
          cell: (row) => (
            <CellLink to={deliveredLink(row.key, f.period.from, f.period.to, f.warehouseId)}>
              {rowLabel(row.key)}
            </CellLink>
          ),
        },
  );
  const specs = visibleColumns(linked, access.can);
  const columns = useReportColumns("bao-cao.doanh-thu", specs);
  const report = useRevenueReport(
    { from: f.period.from, to: f.period.to, warehouseId: f.warehouseId, groupBy: group },
    f.bad === null,
  );
  const profit = access.can("catalog.cost.read");
  const thisKey = group === "month" ? f.today.slice(0, 7) : f.today;

  return (
    <ReportFrame
      title="Doanh thu theo thời gian"
      columns={columns}
      laterColumns={LATER}
      filters={
        <>
          <GroupFilter
            group={group}
            onChange={(v) => {
              f.setParam("theo", v === "month" ? "thang" : "");
            }}
          />
          <LockedItems items={["Thương hiệu", "Danh mục"]} />
        </>
      }
    >
      <ReportBody report={report} isEmpty={(d) => d.rows.length === 0}>
        {(d) => {
          const lines = fillRevenue(d.rows, f.period.from, f.period.to, group).map((r, i): Line => ({
            ...r,
            no: i + 1,
          }));
          const points = lines
            .map((r): RevenuePoint => ({
              label: rowLabel(r.key),
              today: r.key === thisKey,
              delivered: r.delivered,
              profit: profit ? r.profit : undefined,
            }))
            .reverse();
          return (
            <>
              <RevenueChart points={points} profit={profit} />
              <ReportTable
                c={columns}
                specs={specs}
                rows={lines}
                rowKey={(r) => r.key}
                summary={summaryRows(d.total, lines.length)}
              />
              <Notes profit={profit} />
            </>
          );
        }}
      </ReportBody>
    </ReportFrame>
  );
}
