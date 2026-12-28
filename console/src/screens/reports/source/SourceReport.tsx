// Báo cáo Đơn hàng → Theo kênh bán và nguồn (plan docs/plan/bao-cao.md việc 3). Số của máy chủ; %, CVR tính ở đây.
import { useQuery } from "@tanstack/react-query";
import type { OrderSourceFunnel, OrderSourceFunnelRow as SourceRow } from "../../../api";
import { queryKey } from "../../../app/queryClient";
import { Money } from "../../../shared/khung";
import { DATE_BASES, DATE_BASIS_TEXT, ORDER_CHANNEL_TEXT, orderReportLink } from "../../../shared/orderReport";
import { FilterSelect } from "../FilterSelect";
import { useReportAccess } from "../reportAccess";
import { ReportBody, ReportFrame } from "../ReportFrame";
import { ratio } from "../reportRules";
import { loadReportFilters, useSourceReport } from "../reportsApi";
import { CellLink, ReportTable, useReportColumns, type SummaryRow, type TableColumn } from "../ReportTable";
import { cvr } from "../status/statusRules";
import { useReportFilter } from "../useReportFilter";
import { groupRevenue, SOURCE_GROUPS, sourceColumns, sourceLater, type GroupKey, type Part } from "./sourceColumns";

const PERCENT = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 2 });
const percentText = (v: number | null) => (v === null ? "—" : PERCENT.format(v));
const NUMBER = new Intl.NumberFormat("vi-VN");

const rowKey = (r: SourceRow) => `${r.channel}/${r.sourceId ?? ""}`;

export function SourceReport() {
  const f = useReportFilter();
  const access = useReportAccess();
  const basis = DATE_BASES.find((b) => b === f.sp.get("moc")) ?? "created";
  // Thiếu quyền của phần nào thì không lọc theo phần đó: máy chủ chặn cả báo cáo.
  const byChannel = access.can("report.channel.read");
  const bySource = access.can("report.source.read");
  const channel = byChannel ? (f.sp.get("kb") ?? "") : "";
  const pageId = f.sp.get("trang") ?? "";
  const sourceId = bySource ? (f.sp.get("nguon") ?? "") : "";
  const report = useSourceReport(
    { from: f.period.from, to: f.period.to, warehouseId: f.warehouseId, basis, channel, pageId, sourceId },
    f.bad === null && access.known,
  );
  const choices = useQuery({ queryKey: queryKey("reports.filters"), queryFn: loadReportFilters });
  const columns = useReportColumns("bao-cao.kenh-ban", sourceColumns);

  const link = (group: GroupKey, row: SourceRow): string | undefined => {
    const cols = SOURCE_GROUPS.find((g) => g.key === group)?.cols;
    if (cols === undefined || !access.can("order.read")) return undefined;
    return orderReportLink({
      cols,
      basis,
      from: f.period.from,
      to: f.period.to,
      warehouseId: f.warehouseId,
      pageId,
      // Dòng Tổng theo bộ lọc; dòng kênh, dòng nguồn theo chính nó.
      channel: row.channel === "" ? channel : row.channel,
      sourceId: row.sourceId ?? sourceId,
    });
  };

  const value = (row: SourceRow, total: SourceRow, group: GroupKey, part: Part) => {
    const cell = row[group];
    switch (part) {
      case "orders": {
        const to = link(group, row);
        const n = NUMBER.format(cell.orders);
        return to === undefined || cell.orders === 0 ? n : <CellLink to={to}>{n}</CellLink>;
      }
      case "orderShare":
        return percentText(ratio(cell.orders, total[group].orders));
      case "amount":
        return <Money value={groupRevenue(row, group)} />;
      case "amountShare":
        return percentText(ratio(groupRevenue(row, group), groupRevenue(total, group)));
    }
  };

  const specsFor = (total: SourceRow): TableColumn<SourceRow>[] =>
    sourceColumns.map((c): TableColumn<SourceRow> => {
      const { value: v } = c;
      if (v !== undefined) return { ...c, align: "right", cell: (r) => value(r, total, v.group, v.part) };
      if (c.id === "share") {
        return { ...c, align: "right", cell: (r) => percentText(ratio(r.created.orders, total.created.orders)) };
      }
      if (c.id === "cvr") {
        return { ...c, align: "right", cell: (r) => percentText(cvr(r.delivered.orders, r.created.orders)) };
      }
      if (c.id === "source") {
        return { ...c, cell: (r) => <span className="break-words">{r.sourceId === undefined ? "" : r.label}</span> };
      }
      // Cột Nguồn đang tắt thì tên nguồn đứng ngay ở cột đầu.
      // Chỉ có quyền xem nguồn thì không có dòng kênh: mỗi dòng nguồn tự ghi kênh của nó.
      return {
        ...c,
        cell: (r) => {
          if (r.sourceId === undefined || !columns.has("source")) return r.label;
          return byChannel ? "" : (ORDER_CHANNEL_TEXT[r.channel] ?? r.channel);
        },
      };
    });

  const table = (d: OrderSourceFunnel) => {
    const specs = specsFor(d.total);
    const summary: SummaryRow = { key: "total", cells: {} };
    for (const s of specs) summary.cells[s.id] = s.cell(d.total);
    return (
      <ReportTable
        c={columns}
        specs={specs}
        rows={byChannel ? d.rows.filter((r) => r.sourceId === undefined) : d.rows}
        rowKey={rowKey}
        summary={[summary]}
        subRows={(row) =>
          row.sourceId === undefined ? d.rows.filter((r) => r.channel === row.channel && r.sourceId !== undefined) : []
        }
      />
    );
  };

  return (
    <ReportFrame
      title="Đơn hàng theo kênh bán và nguồn"
      columns={columns}
      laterColumns={sourceLater}
      filters={
        <>
          <FilterSelect
            label="Lọc theo ngày"
            className="w-60"
            value={basis === "created" ? "" : basis}
            options={DATE_BASES.map(
              (b) => [b === "created" ? "" : b, b === "created" ? "Ngày tạo đơn" : DATE_BASIS_TEXT[b]] as const,
            )}
            onChange={(v) => {
              f.setParam("moc", v);
            }}
          />
          {byChannel && (
            <FilterSelect
              label="Kênh bán hàng"
              value={channel}
              options={[["", "Mọi kênh bán"], ...Object.entries(ORDER_CHANNEL_TEXT)]}
              onChange={(v) => {
                f.setParam("kb", v);
              }}
            />
          )}
          <FilterSelect
            label="Fanpage"
            value={pageId}
            options={[["", "Mọi Fanpage"], ...(choices.data?.pages ?? []).map((p) => [p.id, p.name] as const)]}
            onChange={(v) => {
              f.setParam("trang", v);
            }}
          />
          {bySource && (
            <FilterSelect
              label="Nguồn đơn hàng"
              value={sourceId}
              options={[["", "Mọi nguồn đơn"], ...(choices.data?.sources ?? []).map((s) => [s.id, s.name] as const)]}
              onChange={(v) => {
                f.setParam("nguon", v);
              }}
            />
          )}
        </>
      }
    >
      <ReportBody report={report} isEmpty={(d) => d.rows.length === 0}>
        {(d) => (
          <>
            {table(d)}
            <p className="text-xs text-muted-foreground">
              Doanh thu của Đơn tạo, Đơn tạo − Hoàn hủy và Đơn thành công đã trừ hàng khách trả; tiền trừ về kênh và
              nguồn của đơn gốc. Lọc theo Ngày gửi hãng vận chuyển thì không trừ.
            </p>
          </>
        )}
      </ReportBody>
    </ReportFrame>
  );
}
