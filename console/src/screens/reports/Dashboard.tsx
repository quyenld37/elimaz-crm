// Màn Tổng quan /bao-cao/tong-quan (Task 239, M6-16; mockup docs/m6/mockup/tong-quan.html trạng thái A–H; BC01, BC05).
// Bảy ô số theo kỳ (có so kỳ trước ▲▼ khi máy chủ trả `previous`), khối "Việc cần làm ngay" (HV12, số hiện tại, không
// theo kỳ; người không có quyền xem doanh số chỉ thấy khối này, HV13), bảng theo kênh, bảng theo ngày khi kỳ dài hơn một
// ngày (thanh ngang bằng CSS, Q15). Mọi số do máy chủ tính (kể cả dòng Tổng); màn chỉ định dạng. Bấm ô số mở danh sách
// chi tiết (ngăn bên phải; điện thoại: trang riêng). Tự tải lại mỗi 60 s khi tab đang hiện (Q21).
import { createContext, useContext, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import {
  getSalesDashboard,
  type ReportAmounts,
  type SalesDashboardChannelRow,
  type SalesDashboardDayRow,
  type SalesDashboardReport,
} from "../../api";
import { unwrap } from "../../app/errors";
import { Button, DataTable, EmptyState, Notice, type DataColumn } from "../../ui";
import { DrilldownPanel } from "./DrilldownPanel";
import { ExportButton, ExportNotice, EXPORTS_PATH } from "./ExportButton";
import { TodoBlock } from "./TodoBlock";
import { useReportAccess } from "./reportAccess";
import { PeriodPicker } from "./PeriodPicker";
import { ReportsPage } from "./ReportsLayout";
import { RunNotice } from "./RunNotice";
import { channelName, parseCell, sameCell, writeCell, type Cell } from "./cells";
import { isDashboard } from "./dashboardData";
import { Delta } from "./Delta";
import { HourChart } from "./HourChart";
import { TopSellers } from "./TopSellers";
import { clockTime, count, dayLabel, periodText, vnd } from "./format";
import { periodError, parsePeriod, vnHour, vnToday, weekday, writePeriod, type Period } from "./period";
import { useExportRun } from "./useRunNotice";
import { useReport } from "./useReport";

export const REFRESH_MS = 60_000;
export const TEXT_BACKGROUND = "Báo cáo nặng, đang chạy nền. Sẽ báo khi xong.";

const SUB =
  "Việc cần làm ngay, cùng số đơn và doanh số của shop theo kỳ. Bấm một ô số để xem danh sách đơn tạo nên số đó.";

const PLACED: Cell = { metric: "placed" };
const ACTIVE: Cell = { metric: "placed_active" };

function emptyText(p: Period): string {
  if (p.preset === "today") return "Chưa có đơn nào lên hôm nay";
  if (p.preset === "yesterday") return "Chưa có đơn nào lên hôm qua";
  return "Chưa có đơn nào lên trong kỳ này";
}

/** Ô đang mở và cách mở một ô (địa chỉ cho ô dạng liên kết, hàm cho ô dạng nút), cấp cho mọi ô số của bản tổng quan. */
interface CellActions {
  open: Cell | null;
  href: (c: Cell) => string;
  onOpen: (c: Cell) => void;
}

const CellContext = createContext<CellActions>({ open: null, href: () => "", onOpen: () => undefined });

interface KpiProps {
  label: string;
  value: string;
  money?: boolean;
  sub?: ReactNode;
  /** Dòng so kỳ trước (Delta). */
  delta?: ReactNode;
  cell: Cell | null;
}

/** Một ô số: liên kết mở danh sách chi tiết khi có đơn; ô 0 đơn là khối tĩnh (không có gì để mở). */
function Kpi({ label, value, money = false, sub, delta, cell }: KpiProps) {
  const { open, href } = useContext(CellContext);
  const body = (
    <>
      <span className="k">{label}</span>
      <span className={money ? "v money" : "v"}>{value}</span>
      {sub !== undefined && <span className="s">{sub}</span>}
      {delta}
    </>
  );
  if (cell === null) return <div className="kpi">{body}</div>;
  return (
    <Link className="kpi" to={href(cell)} aria-current={sameCell(cell, open) ? "true" : undefined}>
      {body}
    </Link>
  );
}

interface CellButtonProps {
  value: string;
  money?: boolean;
  cell: Cell;
}

function CellButton({ value, money = false, cell }: CellButtonProps) {
  const { open, onOpen } = useContext(CellContext);
  return (
    <button
      type="button"
      className={money ? "cell-n money" : "cell-n"}
      aria-pressed={sameCell(cell, open)}
      onClick={() => {
        onOpen(cell);
      }}
    >
      {value}
    </button>
  );
}

const orNone = (n: number, cell: Cell) => (n > 0 ? cell : null);

/** Ô số của bảng: nút mở danh sách khi có đơn, chữ tĩnh khi 0 đơn. */
function NumCell({ n, text, money = false, cell }: { n: number; text: string; money?: boolean; cell: Cell }) {
  if (n > 0) return <CellButton value={text} money={money} cell={cell} />;
  return money ? <span className="money">{text}</span> : text;
}

interface BodyProps {
  d: SalesDashboardReport;
  period: Period;
  at: Date;
  /** Kỳ một ngày: có khối Bán chạy; canStock: người xem đọc được tồn kho (cột Còn bán được). */
  canTop: boolean;
  canStock: boolean;
}

const money = (v: number) => <span className="money">{vnd(v)}</span>;

/** Hai cột "Chưa hủy" và "Doanh số" (đơn chưa hủy) dùng chung cho bảng theo kênh và theo ngày. */
function activeColumns<R extends { active: { orders: number; goodsAmount: number } }>(
  d: SalesDashboardReport,
  cell: (r: R) => Cell,
): DataColumn<R>[] {
  return [
    {
      key: "active",
      header: "Chưa hủy",
      align: "right",
      footer: count(d.active.orders),
      cell: (r) => <NumCell n={r.active.orders} text={count(r.active.orders)} cell={cell(r)} />,
    },
    {
      key: "goods",
      header: "Doanh số",
      align: "right",
      footer: money(d.active.goodsAmount),
      cell: (r) => <NumCell n={r.active.orders} text={vnd(r.active.goodsAmount)} money cell={cell(r)} />,
    },
  ];
}

function channelColumns(d: SalesDashboardReport): DataColumn<SalesDashboardChannelRow>[] {
  const cells = (r: SalesDashboardChannelRow) => ({
    placed: { metric: "placed", dimension: "channel", key: r.channel } as const,
    active: { metric: "placed_active", dimension: "channel", key: r.channel } as const,
  });
  return [
    { key: "channel", header: "Kênh", footer: "Tổng", cell: (r) => channelName(r.channel) },
    {
      key: "placed",
      header: "Đơn lên",
      align: "right",
      footer: count(d.placed.orders),
      cell: (r) => <NumCell n={r.placed.orders} text={count(r.placed.orders)} cell={cells(r).placed} />,
    },
    ...activeColumns<SalesDashboardChannelRow>(d, (r) => cells(r).active),
    {
      key: "ship",
      header: "Phí ship thu khách",
      align: "right",
      footer: money(d.active.shippingFeeCharged),
      cell: (r) => money(r.active.shippingFeeCharged),
    },
  ];
}

function dayColumns(d: SalesDashboardReport): DataColumn<SalesDashboardDayRow>[] {
  const maxDay = Math.max(0, ...d.byDay.map((r) => r.active.goodsAmount));
  const completed: Cell["basis"] = "completed";
  const active = (r: SalesDashboardDayRow): Cell => ({ metric: "placed_active", dimension: "day", key: r.day });
  const done = (r: SalesDashboardDayRow): Cell => ({
    metric: "delivered",
    basis: completed,
    dimension: "day",
    key: r.day,
  });
  return [
    {
      key: "day",
      header: "Ngày",
      footer: "Tổng",
      cell: (r) => (
        <>
          <span>{dayLabel(r.day)}</span> <span className="muted">{weekday(r.day)}</span>
        </>
      ),
    },
    {
      key: "bar",
      header: "Doanh số",
      cell: (r) => {
        const pct = maxDay === 0 ? 0 : Math.round((r.active.goodsAmount * 100) / maxDay);
        return (
          <div className="bar is-day">
            <i style={{ width: `${String(pct)}%` }} />
          </div>
        );
      },
    },
    ...activeColumns<SalesDashboardDayRow>(d, active),
    {
      key: "delivered",
      header: "Thành công",
      align: "right",
      footer: count(d.delivered.orders),
      cell: (r) => <NumCell n={r.delivered.orders} text={count(r.delivered.orders)} cell={done(r)} />,
    },
    {
      key: "deliveredGoods",
      header: "Doanh số thành công",
      align: "right",
      footer: money(d.delivered.goodsAmount),
      cell: (r) => <NumCell n={r.delivered.orders} text={vnd(r.delivered.goodsAmount)} money cell={done(r)} />,
    },
  ];
}

function Overview({ d, period, at, canTop, canStock }: BodyProps) {
  const completed: Cell["basis"] = "completed";
  const amount = (a: ReportAmounts) => money(a.goodsAmount);
  return (
    <>
      <div className="meta">
        <span>
          Đơn lên, doanh số, hủy theo <b>ngày lên đơn</b>; thành công, hoàn theo <b>ngày hoàn tất</b>; hàng khách trả
          theo <b>ngày nhận trả</b> · {periodText(period.from, period.to)}, giờ Việt Nam
        </span>
        <span>
          Cập nhật lúc <b>{clockTime(at)}</b> · tự tải lại mỗi 60 giây
        </span>
      </div>

      <div className="kpis is-6">
        <Kpi
          label="Đơn lên"
          value={count(d.placed.orders)}
          sub={`gồm ${count(d.cancelled.orders)} đơn đã hủy`}
          delta={<Delta cur={d.placed.orders} prev={d.previous?.placed.orders} />}
          cell={orNone(d.placed.orders, PLACED)}
        />
        <Kpi
          label="Doanh số"
          value={vnd(d.active.goodsAmount)}
          money
          sub={`${count(d.active.orders)} đơn chưa hủy`}
          delta={<Delta cur={d.active.goodsAmount} prev={d.previous?.active.goodsAmount} />}
          cell={orNone(d.active.orders, ACTIVE)}
        />
        <Kpi
          label="Giá trị TB"
          value={d.avgGoodsAmount === null ? "—" : vnd(d.avgGoodsAmount)}
          money
          sub={d.avgGoodsAmount === null ? undefined : `doanh số ÷ ${count(d.active.orders)} đơn`}
          delta={
            d.avgGoodsAmount === null ? undefined : (
              <Delta cur={d.avgGoodsAmount} prev={d.previous?.avgGoodsAmount ?? undefined} />
            )
          }
          cell={orNone(d.active.orders, ACTIVE)}
        />
        <Kpi
          label="Đơn hủy"
          value={count(d.cancelled.orders)}
          sub="theo ngày lên đơn"
          delta={<Delta cur={d.cancelled.orders} prev={d.previous?.cancelled.orders} badUp />}
          cell={orNone(d.cancelled.orders, { metric: "cancelled" })}
        />
        <Kpi
          label="Thành công"
          value={count(d.delivered.orders)}
          sub={<>{amount(d.delivered)} · theo ngày hoàn tất</>}
          delta={<Delta cur={d.delivered.orders} prev={d.previous?.delivered.orders} />}
          cell={orNone(d.delivered.orders, { metric: "delivered", basis: completed })}
        />
        <Kpi
          label="Hoàn"
          value={count(d.returned.orders)}
          sub={<>{amount(d.returned)} · theo ngày hoàn tất</>}
          delta={<Delta cur={d.returned.orders} prev={d.previous?.returned.orders} badUp />}
          cell={orNone(d.returned.orders, { metric: "returned", basis: completed })}
        />
        <Kpi
          label="Hàng khách trả"
          value={`${count(d.customerReturns.items)} cái`}
          sub={
            <>
              <span className="money">{vnd(d.customerReturns.refundAmount)}</span> hoàn tiền · theo ngày nhận trả
            </>
          }
          cell={orNone(d.customerReturns.items, { metric: "customer_returned" })}
        />
      </div>

      {d.placed.orders === 0 && (
        <EmptyState title={emptyText(period)} text="Đơn nháp chưa chốt không tính. Chọn kỳ khác để xem số cũ." />
      )}

      {d.byHour !== undefined && period.from === period.to && (
        <HourChart
          rows={d.byHour}
          previous={d.previous?.byHour}
          upTo={period.to === vnToday(at) ? vnHour(at) : 23}
          labels={
            period.to === vnToday(at) ? { cur: "hôm nay", prev: "hôm qua" } : { cur: "ngày này", prev: "ngày trước" }
          }
        />
      )}

      {canTop && <TopSellers day={period.from} today={vnToday(at)} canStock={canStock} />}

      {d.byChannel.length > 0 && (
        <div className="stack-sm">
          <h3>Theo kênh</h3>
          <DataTable<SalesDashboardChannelRow>
            caption="Theo kênh"
            columns={channelColumns(d)}
            rows={d.byChannel}
            rowKey={(r) => r.channel}
          />
          {d.byChannel.some((r) => r.channel === "unknown") && (
            <p className="xs muted">
              &quot;Không xác định&quot; là đơn thiếu kênh (dữ liệu cũ, lỗi nhập); không tự gán vào Facebook.
            </p>
          )}
        </div>
      )}
      <p className="small muted">Doanh số = tiền hàng sau giảm giá, chưa gồm ship; chưa phải doanh thu kế toán.</p>

      {d.byDay.length > 0 && (
        <div className="stack-sm">
          <h3>Theo ngày</h3>
          <DataTable<SalesDashboardDayRow>
            caption="Theo ngày"
            columns={dayColumns(d)}
            rows={d.byDay}
            rowKey={(r) => r.day}
          />
          <p className="xs muted">
            Đơn chưa hủy, doanh số theo ngày lên đơn; thành công theo ngày hoàn tất. Thanh dài nhất = ngày có doanh số
            lớn nhất của kỳ.
          </p>
        </div>
      )}
    </>
  );
}

export function Dashboard() {
  const [sp, setSp] = useSearchParams();
  const access = useReportAccess();
  // Chưa biết quyền (me đang tải) thì chưa gọi báo cáo; không có quyền xem doanh số thì chỉ có khối Việc cần làm (HV13).
  const canSales = access.known && access.can("report.sales.read");
  const today = vnToday(new Date());
  const period = parsePeriod(sp, today);
  const bad = periodError(period, today);
  const open = parseCell(sp);
  const params = { from: period.from, to: period.to };

  const rep = useReport<SalesDashboardReport>({
    report: "dashboard",
    params,
    load: () => unwrap(getSalesDashboard({ query: params })),
    parse: (v) => (isDashboard(v) ? v : null),
    refreshMs: REFRESH_MS,
    enabled: bad === null && canSales,
  });
  const exp = useExportRun({ report: "dashboard", params, title: `Tổng quan ${periodText(period.from, period.to)}` });

  const withCell = (c: Cell | null) => {
    const next = new URLSearchParams(sp);
    writeCell(next, c);
    return next;
  };
  const href = (c: Cell) => `?${withCell(c).toString()}`;
  const actions: CellActions = {
    open,
    href,
    onOpen: (c) => {
      setSp(withCell(c));
    },
  };
  const loading = rep.phase === "loading" && bad === null;

  const onPeriod = (p: Period) => {
    const next = withCell(null);
    writePeriod(next, p);
    setSp(next);
  };

  const showPanel = canSales && open !== null && rep.phase === "ready";
  return (
    <ReportsPage
      title="Tổng quan"
      sub={canSales ? SUB : "Việc cần làm ngay của bạn."}
      salesScope
      actions={
        canSales ? (
          <>
            <Button
              variant="text"
              disabled={loading || bad !== null || rep.phase === "background"}
              onClick={rep.reload}
            >
              Tải lại
            </Button>
            <ExportButton exp={exp} disabled={loading || bad !== null} />
          </>
        ) : undefined
      }
    >
      <ExportNotice exp={exp} />
      <div className={showPanel ? "dd is-open" : "dd"}>
        <div className="rep-main stack">
          <TodoBlock />
          {canSales && (
            <>
              <PeriodPicker
                key={`${period.preset}|${period.from}|${period.to}`}
                value={period}
                today={today}
                onChange={onPeriod}
                disabled={loading}
              />
              {loading && <Notice tone="info" title="Đang tải số liệu…" />}
              {rep.phase === "error" && (
                <Notice tone="err" title="Không tải được báo cáo." action={{ label: "Thử lại", onClick: rep.reload }}>
                  {rep.message}
                </Notice>
              )}
              {rep.phase === "background" && (
                <>
                  <RunNotice
                    text={TEXT_BACKGROUND}
                    action={
                      <Button size="sm" to={EXPORTS_PATH}>
                        Tệp xuất
                      </Button>
                    }
                  />
                  {rep.message !== null && (
                    <Notice tone="err" title={rep.message} action={{ label: "Thử lại", onClick: rep.retryRun }} />
                  )}
                </>
              )}
              {rep.phase === "failed" && (
                <Notice tone="err" title={rep.message ?? undefined}>
                  Thử kỳ ngắn hơn (ví dụ một tháng), rồi bấm Tải lại.
                </Notice>
              )}
              {rep.phase === "ready" && rep.data !== null && rep.updatedAt !== null && (
                <CellContext value={actions}>
                  <Overview
                    d={rep.data}
                    period={period}
                    at={rep.updatedAt}
                    canTop={period.from === period.to}
                    canStock={access.can("inventory.read")}
                  />
                </CellContext>
              )}
            </>
          )}
        </div>
        {showPanel && (
          <DrilldownPanel
            cell={open}
            period={period}
            onClose={() => {
              setSp(withCell(null), { replace: true });
            }}
          />
        )}
      </div>
    </ReportsPage>
  );
}
