// /ctv/bao-cao: báo cáo CTV theo khoảng ngày (mặc định 30 ngày): bảng theo CTV và theo ngày.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { getAffiliateReport, type AffiliateDayRow, type AffiliateReportRow } from "../../api";
import { unwrap } from "../../app/errors";
import {
  DataTable,
  DateRange,
  PageHeader,
  PageState,
  Stack,
  StatTile,
  StatTiles,
  vnLocalToIso,
  type DataColumn,
  type DateRangeValue,
  Bar,
  Tip,
} from "../../ui";
import { Card } from "./Card";
import { CtvNav } from "./CtvNav";
import { ctvKey, num, vnd, ymdToday } from "./ctvData";
import "./ctv.css";

/** Tỷ lệ ra đơn = đơn / lượt bấm; chưa có lượt bấm thì "—". */
export function conversion(orders: number, clicks: number): string {
  if (clicks <= 0) return "—";
  return `${(Math.round((orders / clicks) * 1000) / 10).toLocaleString("vi-VN")}%`;
}

const COLUMNS: readonly DataColumn<AffiliateReportRow>[] = [
  {
    key: "aff",
    header: "CTV",
    grow: true,
    phone: "title",
    cell: (r) => (
      <Tip text={r.fullName}>
        <Link to={`/ctv/${r.affiliateId}`}>{`${r.code} · ${r.fullName}`}</Link>
      </Tip>
    ),
  },
  { key: "clicks", header: "Lượt bấm", kind: "number", phone: "hide", cell: (r) => num(r.clicks) },
  { key: "orders", header: "Đơn", kind: "number", phone: "meta", cell: (r) => num(r.orders) },
  { key: "conv", header: "Tỷ lệ ra đơn", kind: "number", phone: "hide", cell: (r) => conversion(r.orders, r.clicks) },
  { key: "ret", header: "Đơn khách cũ", kind: "number", phone: "hide", cell: (r) => num(r.returningOrders) },
  { key: "cancel", header: "Hủy", kind: "number", phone: "hide", cell: (r) => num(r.cancelledOrders) },
  { key: "rev", header: "Doanh thu đã giao", kind: "money", phone: "value", cell: (r) => vnd(r.deliveredAmount) },
  { key: "est", header: "Dự kiến", kind: "money", phone: "hide", cell: (r) => vnd(r.estimated) },
  { key: "pend", header: "Chờ duyệt", kind: "money", phone: "hide", cell: (r) => vnd(r.pending) },
  { key: "appr", header: "Được duyệt", kind: "money", phone: "hide", cell: (r) => vnd(r.approved) },
  { key: "paid", header: "Đã trả", kind: "money", phone: "hide", cell: (r) => vnd(r.paid) },
];

const DAY_COLUMNS: readonly DataColumn<AffiliateDayRow>[] = [
  { key: "day", header: "Ngày", kind: "date", phone: "title", cell: (r) => r.day.split("-").reverse().join("/") },
  { key: "clicks", header: "Lượt bấm", kind: "number", phone: "meta", cell: (r) => num(r.clicks) },
  { key: "orders", header: "Đơn", kind: "number", phone: "value", cell: (r) => num(r.orders) },
];

export function ReportPage() {
  const [range, setRange] = useState<DateRangeValue>(() => ({
    from: `${ymdToday(-29)}T00:00`,
    to: `${ymdToday()}T23:59`,
  }));
  const from = vnLocalToIso(range.from);
  const to = vnLocalToIso(range.to, true);
  const q = useQuery({
    queryKey: ctvKey("report", from, to),
    enabled: from !== undefined && to !== undefined,
    queryFn: () => unwrap(getAffiliateReport({ query: { from: from ?? "", to: to ?? "" } })),
  });
  return (
    <Stack gap="lg">
      <PageHeader title="Báo cáo CTV" meta="Lượt bấm, đơn và hoa hồng của từng CTV trong khoảng ngày chọn." />
      <CtvNav />
      <DateRange label="Khoảng ngày" value={range} onChange={setRange} />
      <PageState query={q} label="Đang tải báo cáo" what="xem báo cáo CTV" skeleton={{ kind: "table" }}>
        {(r) => {
          const sum = (f: (x: AffiliateReportRow) => number) => r.byAffiliate.reduce((n, x) => n + f(x), 0);
          const maxDay = Math.max(1, ...r.byDay.map((d) => d.orders));
          return (
            <Stack gap="lg">
              <StatTiles label="Tổng trong khoảng">
                <StatTile label="Lượt bấm" value={num(sum((x) => x.clicks))} />
                <StatTile
                  label="Đơn"
                  value={num(sum((x) => x.orders))}
                  sub={`Ra đơn ${conversion(
                    sum((x) => x.orders),
                    sum((x) => x.clicks),
                  )}`}
                />
                <StatTile label="Doanh thu đã giao" value={vnd(sum((x) => x.deliveredAmount))} />
                <StatTile label="Hoa hồng được duyệt" value={vnd(sum((x) => x.approved))} />
              </StatTiles>
              <Card title="Theo CTV">
                <DataTable
                  caption="Báo cáo theo CTV"
                  columns={COLUMNS}
                  rows={r.byAffiliate}
                  rowKey={(x) => x.affiliateId}
                  empty={{ title: "Chưa có số liệu trong khoảng này" }}
                />
              </Card>
              <Card title="Theo ngày">
                {r.byDay.length > 0 && (
                  <div className="ctv-bars" role="img" aria-label="Biểu đồ số đơn theo ngày">
                    {r.byDay.map((d) => (
                      <div className="ctv-bar" key={d.day}>
                        <span className="small">{d.day.split("-").slice(1).reverse().join("/")}</span>
                        <Bar
                          value={Math.round((d.orders / maxDay) * 100)}
                          className="bg-transparent [&>[data-slot=progress-indicator]]:bg-primary"
                        />
                        <span className="small num">{num(d.orders)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <DataTable
                  caption="Báo cáo theo ngày"
                  columns={DAY_COLUMNS}
                  rows={r.byDay}
                  rowKey={(x) => x.day}
                  empty={{ title: "Chưa có số liệu theo ngày" }}
                />
              </Card>
            </Stack>
          );
        }}
      </PageState>
    </Stack>
  );
}
