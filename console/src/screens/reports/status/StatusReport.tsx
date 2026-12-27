// Báo cáo Đơn hàng → Theo trạng thái (plan docs/plan/bao-cao.md việc 3). Số 17 trạng thái là của máy chủ; gộp cột rút
// gọn và tiền cột Tổng theo statusRules.ts. Bấm một số ra danh sách đúng các đơn đó (shared/orderReport.ts).
import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { OrderStatusCell as Cell, OrderStatusMatrixRow as StatusRow } from "../../../api";
import { Money } from "../../../shared/khung";
import {
  DATE_BASES,
  DATE_BASIS_TEXT,
  orderReportLink,
  STATUS_COL_TEXT,
  STATUS_COLS,
  STATUS_GROUP_KEYS,
  STATUS_GROUPS,
  type OrderReportFilter,
  type StatusCol,
} from "../../../shared/orderReport";
import { FilterSelect } from "../FilterSelect";
import { dayLabel } from "../format";
import { addDays } from "../period";
import { useStatusReport } from "../reportsApi";
import { useReportAccess } from "../reportAccess";
import { ReportBody, ReportFrame } from "../ReportFrame";
import { ratio } from "../reportRules";
import { CellLink, ReportTable, TwoLine, useReportColumns, type SummaryRow, type TableColumn } from "../ReportTable";
import { useReportFilter } from "../useReportFilter";
import { compact, fillStatus, rowTotal } from "./statusRules";

type StatusTab = "time" | "warehouse" | "staff" | "channel";
const TABS: readonly { key: string; tab: StatusTab; text: string; head: string }[] = [
  { key: "", tab: "time", text: "Thời gian", head: "Thời gian" },
  { key: "kho", tab: "warehouse", text: "Kho hàng", head: "Kho hàng" },
  { key: "nhan-vien", tab: "staff", text: "Nhân viên", head: "Nhân viên" },
  { key: "kenh", tab: "channel", text: "Kênh bán", head: "Kênh bán" },
];

/** Một cột số: số của dòng và các trạng thái mở ra khi bấm. */
interface Metric {
  id: string;
  label: string;
  cols: readonly StatusCol[];
  of: (row: StatusRow) => Cell;
}

const TOTAL: Metric = { id: "total", label: "Tổng", cols: STATUS_COLS, of: (r) => rowTotal(r.cells) };
const SHORT: readonly Metric[] = STATUS_GROUP_KEYS.map((k) => ({
  id: k,
  label: STATUS_GROUPS[k].text,
  cols: STATUS_GROUPS[k].cols,
  of: (r) => compact(r.cells)[k],
}));
const FULL: readonly Metric[] = STATUS_COLS.map((c) => ({
  id: c,
  label: STATUS_COL_TEXT[c],
  cols: [c],
  of: (r) => r.cells[c],
}));

/** Cột theo tab và chế độ: tab Kho hàng đặt cột Tổng Đơn ngay sau cột đầu. */
function metricsOf(tab: StatusTab, full: boolean): readonly Metric[] {
  const cols = full ? FULL : SHORT;
  if (tab === "warehouse") return [{ ...TOTAL, label: "Tổng Đơn" }, ...cols];
  return full ? cols : [...cols, TOTAL];
}

const PERCENT = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 });
const percentText = (v: number | null) => (v === null ? "—" : PERCENT.format(v));
const NUMBER = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

const monthLabel = (key: string) => `${key.slice(5)}/${key.slice(0, 4)}`;
const timeLabel = (key: string) => (key.length === 7 ? monthLabel(key) : dayLabel(key));

/** Ngày đầu, ngày cuối của một dòng "ngày" hay "tháng", cắt theo kỳ đang xem. */
function daysOfKey(key: string, from: string, to: string): [string, string] {
  if (key.length !== 7) return [key, key];
  const first = `${key}-01`;
  const next = addDays(first, 31).slice(0, 7);
  const last = addDays(`${next}-01`, -1);
  return [first > from ? first : from, last < to ? last : to];
}

const NOTICE_KEY = "bao-cao.trang-thai.luu-y";

function Notice() {
  const [closed, setClosed] = useState(() => {
    try {
      return localStorage.getItem(NOTICE_KEY) === "1";
    } catch {
      return false;
    }
  });
  if (closed) return null;
  return (
    <Card className="flex-row items-start gap-3 border-st-amber-line bg-st-amber-bg p-3 text-st-amber-fg">
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">Lưu ý</p>
        <ul className="list-disc pl-4">
          <li>Đơn tạo lâu vẫn ở Xác nhận, Đóng gói thì kiểm tra lại.</li>
          <li>Đơn gửi hãng lâu chưa thành công hay hoàn về thì kiểm tra, khiếu nại.</li>
        </ul>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Đóng lưu ý"
        onClick={() => {
          setClosed(true);
          try {
            localStorage.setItem(NOTICE_KEY, "1");
          } catch {
            // Máy chặn lưu: chỉ đóng trong lần mở này.
          }
        }}
      >
        <X />
      </Button>
    </Card>
  );
}

function Notes() {
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <p>Chú ý</p>
      <ul className="flex list-disc flex-col gap-1 pl-4">
        <li>Báo cáo chỉ tính đơn chuyển hàng tận nhà, không tính đơn mua tại quầy, đơn đổi và đơn trả.</li>
        <li>Số đơn ở cột Tổng gồm mọi trạng thái.</li>
        <li>
          Tiền ở cột Tổng = tiền hàng đã trừ chiết khấu của Xác nhận + Đóng gói + Đang chuyển + Thất bại + Thành công;
          không tính Hủy (gồm cả Hết hàng) và Chuyển hoàn (gồm cả Xác nhận hoàn).
        </li>
        {Object.values(STATUS_GROUPS)
          .filter((g) => g.cols.length > 1)
          .map((g) => (
            <li key={g.text}>
              {g.text} = {g.cols.map((c) => STATUS_COL_TEXT[c]).join(" + ")}.
            </li>
          ))}
        <li>Đơn đang gửi hãng hay đang yêu cầu hủy tính ở trạng thái trước đó.</li>
      </ul>
    </div>
  );
}

function cellView(cell: Cell, share: number | null, to: string | undefined) {
  const n = NUMBER.format(cell.orders);
  return (
    <TwoLine
      main={
        <>
          {to === undefined || cell.orders === 0 ? n : <CellLink to={to}>{n}</CellLink>}{" "}
          <span className="text-xs font-normal text-foreground-mid">({percentText(share)})</span>
        </>
      }
      sub={<Money value={cell.amount} />}
    />
  );
}

export function StatusReport() {
  const f = useReportFilter();
  const access = useReportAccess();
  const current = TABS.find((t) => t.key === (f.sp.get("tab") ?? "")) ?? TABS[0];
  const tab = current?.tab ?? "time";
  const basis = DATE_BASES.find((b) => b === f.sp.get("moc")) ?? "created";
  const full = f.sp.get("xem") === "chi-tiet";
  const group = f.sp.get("theo") === "thang" ? "month" : "day";
  const report = useStatusReport(
    {
      from: f.period.from,
      to: f.period.to,
      warehouseId: f.warehouseId,
      basis,
      rowBy: tab === "time" ? group : tab,
    },
    f.bad === null,
  );
  const metrics = metricsOf(tab, full);

  const link = (metric: Metric, row: StatusRow | undefined): string | undefined => {
    if (!access.can("order.read")) return undefined;
    let [from, to] = [f.period.from, f.period.to];
    const filter: Partial<OrderReportFilter> = { warehouseId: f.warehouseId };
    if (row !== undefined) {
      if (tab === "time") [from, to] = daysOfKey(row.key, from, to);
      else if (tab === "warehouse") filter.warehouseId = row.key;
      else if (tab === "staff") filter.careBy = row.key;
      else filter.sourceId = row.key;
    }
    return orderReportLink({ ...filter, cols: metric.cols, basis, from, to });
  };

  const specs: TableColumn<StatusRow>[] = [
    {
      id: "name",
      label: current?.head ?? "",
      width: tab === "time" ? 112 : 160,
      locked: true,
      pin: "start",
      cell: (r) => <span className="break-words">{r.label}</span>,
    },
    ...metrics.map((m): TableColumn<StatusRow> => ({
      id: m.id,
      label: m.label,
      width: 136,
      align: "right",
      ...(m.id === "total" ? { locked: true } : {}),
      cell: (row) => {
        const cell = m.of(row);
        return cellView(cell, ratio(cell.orders, rowTotal(row.cells).orders), link(m, row));
      },
    })),
  ];
  // Chỉ tab Kênh bán có nút Cột; tab khác không bị ẩn cột theo lựa chọn ở đó.
  const plain = useReportColumns("bao-cao.trang-thai", specs);
  const picked = useReportColumns("bao-cao.trang-thai.kenh", specs);
  const columns = tab === "channel" ? picked : plain;

  const summary = (total: StatusRow, count: number): SummaryRow[] => {
    const rows: SummaryRow[] = [
      { key: "total", cells: { name: "Tổng" } },
      { key: "average", cells: { name: "Trung bình" } },
      { key: "share", cells: { name: "%" } },
    ];
    const [sum, average, share] = rows;
    if (sum === undefined || average === undefined || share === undefined) return rows;
    const all = rowTotal(total.cells).orders;
    for (const m of metrics) {
      const cell = m.of(total);
      sum.cells[m.id] = cellView(cell, ratio(cell.orders, all), link(m, undefined));
      average.cells[m.id] = (
        <TwoLine
          main={NUMBER.format(ratio(cell.orders, count) ?? 0)}
          sub={<Money value={Math.round(ratio(cell.amount, count) ?? 0)} />}
        />
      );
      share.cells[m.id] = percentText(ratio(cell.orders, all));
    }
    return rows;
  };

  return (
    <ReportFrame
      title="Đơn hàng theo trạng thái"
      {...(tab === "channel" ? { columns } : {})}
      top={
        <>
          <Tabs
            value={tab}
            onValueChange={(v) => {
              f.setParam("tab", TABS.find((t) => t.tab === v)?.key ?? "");
            }}
          >
            <div className="no-scrollbar overflow-x-auto border-b">
              <TabsList variant="line" aria-label="Xem theo" className="h-11 min-w-max justify-start">
                {TABS.map((t) => (
                  <TabsTrigger
                    key={t.tab}
                    value={t.tab}
                    className="flex-none px-3 after:bg-primary data-active:text-primary-strong"
                  >
                    {t.text}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          </Tabs>
          <Notice />
        </>
      }
      filters={
        <>
          {tab === "time" && (
            <FilterSelect
              label="Hiển thị"
              className="w-40"
              value={group === "month" ? "thang" : ""}
              options={[
                ["", "Theo ngày"],
                ["thang", "Theo tháng"],
              ]}
              onChange={(v) => {
                f.setParam("theo", v);
              }}
            />
          )}
          <FilterSelect
            label="Lọc theo ngày"
            className="w-60"
            value={basis === "created" ? "" : basis}
            options={DATE_BASES.map((b) => [b === "created" ? "" : b, DATE_BASIS_TEXT[b]] as const)}
            onChange={(v) => {
              f.setParam("moc", v);
            }}
          />
          <FilterSelect
            label="Chế độ hiển thị"
            className="w-64"
            value={full ? "chi-tiet" : ""}
            options={[
              ["", "Xem rút gọn các trạng thái"],
              ["chi-tiet", "Xem chi tiết các trạng thái"],
            ]}
            onChange={(v) => {
              f.setParam("xem", v);
            }}
          />
        </>
      }
    >
      <ReportBody report={report} isEmpty={(d) => d.rows.length === 0}>
        {(d) => {
          const rows = tab === "time" ? fillStatus(d.rows, f.period.from, f.period.to, group, timeLabel) : d.rows;
          return (
            <>
              <ReportTable
                c={columns}
                specs={specs}
                rows={rows}
                rowKey={(r) => r.key}
                summary={summary(d.total, rows.length)}
              />
              <Notes />
            </>
          );
        }}
      </ReportBody>
    </ReportFrame>
  );
}
