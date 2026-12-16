// Màn Tổng quan /bao-cao/tong-quan (Task 239, M6-16; mockup docs/m6/mockup/tong-quan.html trạng thái A–H; BC01, BC05).
// Bốn số chính theo kỳ (mockup man-chinh, tỷ lệ hoàn trong kỳ là số thứ tư) (có so kỳ trước ▲▼ khi máy chủ trả `previous`), khối "Việc cần làm ngay" (HV12, số hiện tại, không
// theo kỳ; người không có quyền xem doanh số chỉ thấy khối này, HV13), thanh tỷ lệ theo kênh, bảng theo ngày khi kỳ dài hơn một
// ngày (thanh ngang bằng CSS, Q15). Mọi số do máy chủ tính (kể cả dòng Tổng); màn chỉ định dạng. Bấm ô số mở danh sách
// chi tiết (ngăn bên phải; điện thoại: trang riêng). Tự tải lại mỗi 60 s khi tab đang hiện (Q21).
// Task 700 (mockup docs/mockups/ux-1612/src/tong-quan.html, chủ shop chốt 16/12): Việc cần làm ngay ở đầu thành ô lớn;
// ô Doanh số là ô chính (featured) so cùng giờ hôm qua (previous.sameHourUntil) và có thanh mục tiêu ngày (Cài đặt đơn,
// dailyRevenueTarget; 0 = chưa đặt thì không có thanh); biểu đồ giờ dạng cột cạnh Theo kênh; dưới cùng ba thẻ Bán chạy,
// Sắp hết đang bán chạy, Khách đáng chú ý.
import { createContext, useContext, type ReactNode } from "react";
import { Link } from "react-router";
import {
  getSalesDashboard,
  type SalesDashboardDayRow,
  type SalesDashboardProfit,
  type SalesDashboardReport,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useOrderSettings } from "../don/orderData";
import {
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  StatTile,
  StatTiles,
  type DataColumn,
} from "../../ui";
import { AttentionCustomers } from "./AttentionCustomers";
import { CalcNote } from "./CalcNote";
import { LowStockSellers } from "./LowStockSellers";
import { DrilldownPanel } from "./DrilldownPanel";
import { EXPORTS_PATH } from "./ExportButton";
import { TodoBlock } from "./TodoBlock";
import { useReportAccess } from "./reportAccess";
import { ReportPeriodPicker, SalesReportPage } from "./SalesReportPage";
import { RunNotice } from "./RunNotice";
import { channelName, parseCell, sameCell, writeCell, type Cell } from "./cells";
import { CellNumber } from "./CellNumber";
import { isDashboard } from "./dashboardData";
import { Delta, PointsDelta, rateText } from "./Delta";
import { HourChart, shortMoney } from "./HourChart";
import { TopSellers } from "./TopSellers";
import { clockTime, count, dayLabel, periodText, vnd } from "./format";
import { vnHour, vnToday, weekday, writePeriod, type Period } from "./period";
import { useExportRun } from "./useRunNotice";
import { useReport } from "./useReport";
import { useReportPeriod } from "./useReportPeriod";

export const REFRESH_MS = 60_000;
export const TEXT_BACKGROUND = "Báo cáo nặng, đang chạy nền. Sẽ báo khi xong.";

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
  featured?: boolean;
  extra?: ReactNode;
  /** Số đủ khi value là số gọn (chú thích khi rê chuột). */
  full?: string;
}

/** Một ô số (StatTile): liên kết mở danh sách chi tiết khi có đơn; ô 0 đơn là khối tĩnh (không có gì để mở). */
function Kpi({ label, value, money = false, sub, delta, cell, featured = false, extra, full }: KpiProps) {
  const { open, href } = useContext(CellContext);
  const v = money ? (
    <span className="money" title={full}>
      {value}
    </span>
  ) : (
    value
  );
  const common = { label, value: v, sub, delta, featured, extra };
  if (cell === null) return <StatTile {...common} />;
  return <StatTile {...common} to={href(cell)} current={sameCell(cell, open)} />;
}

/** Tiền gọn cho ô số phụ (mockup ux-1612: "7,9tr", "683k"); dưới 1.000 đ, âm giữ dấu. */
export function compactMoney(v: number): string {
  if (Math.abs(v) < 1000) return vnd(v);
  return v < 0 ? `−${shortMoney(-v)}` : shortMoney(v);
}

/** Phần trăm đã đạt của mục tiêu ngày (làm tròn xuống, có thể quá 100). */
export function targetPercent(goods: number, target: number): number {
  return target <= 0 ? 0 : Math.floor((goods * 100) / target);
}

/** Thanh mục tiêu ngày dưới ô Doanh số (Task 700, ca 4): đầy tới 100%. */
function TargetBar({ pct }: { pct: number }) {
  return (
    <span
      className="bar dash-target"
      role="progressbar"
      aria-label="Mục tiêu doanh số ngày"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(100, pct)}
    >
      <i style={{ width: `${String(Math.min(100, pct))}%` }} />
    </span>
  );
}

const orNone = (n: number, cell: Cell) => (n > 0 ? cell : null);

/** Ô số của bảng: nút mở danh sách khi có đơn, chữ tĩnh khi 0 đơn. */
function NumCell({ n, text, money = false, cell }: { n: number; text: string; money?: boolean; cell: Cell }) {
  const { open, onOpen } = useContext(CellContext);
  return <CellNumber n={n} text={text} money={money} cell={cell} open={open} onOpen={onOpen} />;
}

interface BodyProps {
  d: SalesDashboardReport;
  period: Period;
  at: Date;
  /** Kỳ một ngày: có khối Bán chạy; canStock: người xem đọc được tồn kho (cột Còn bán được). */
  canTop: boolean;
  canStock: boolean;
  canBirthday: boolean;
  canCustomers: boolean;
  /** Mục tiêu doanh số ngày (đồng); 0 hay chưa đọc được → không có thanh mục tiêu. */
  target: number;
}

/** Địa chỉ Báo cáo đơn giữ nguyên kỳ đang xem. */
function ordersReportHref(p: Period): string {
  const next = new URLSearchParams();
  writePeriod(next, p);
  return `/bao-cao/don?${next.toString()}`;
}

/** Tỷ lệ hoàn trong kỳ = hoàn ÷ (thành công + hoàn), cùng ngày hoàn tất; chưa có đơn xong thì "—". */
function returnRate(d: SalesDashboardReport): string {
  return rateText(d.returned.orders, d.delivered.orders);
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

/** Tỷ lệ doanh số (đơn chưa hủy) theo kênh (mockup ux-1612 Tổng quan "Theo kênh"): thanh chia đoạn trên cùng, mỗi kênh
 * một dòng có chấm màu cùng đoạn, tên kênh, số đơn và doanh số (bấm mở danh sách đơn của kênh). */
function ChannelShare({ d }: { d: SalesDashboardReport }) {
  const total = d.byChannel.reduce((sum, r) => sum + r.active.goodsAmount, 0);
  return (
    <section className="card stack-sm" aria-label="Theo kênh">
      <h3>Theo kênh</h3>
      <div className="bar chan-bar" role="img" aria-label="Tỷ lệ doanh số theo kênh">
        {total > 0 &&
          d.byChannel.map((r) => (
            <i key={r.channel} style={{ width: `${String((r.active.goodsAmount * 100) / total)}%` }} />
          ))}
      </div>
      <ul className="chan-list">
        {d.byChannel.map((r, i) => (
          <li key={r.channel}>
            <i className={`hc-dot is-k${String(Math.min(4, i + 1))}`} aria-hidden="true" />
            <b>{channelName(r.channel)}</b>
            <span className="xs muted">{`${count(r.active.orders)} đơn`}</span>
            <NumCell
              n={r.active.orders}
              text={vnd(r.active.goodsAmount)}
              money
              cell={{ metric: "placed_active", dimension: "channel", key: r.channel }}
            />
          </li>
        ))}
      </ul>
      {d.byChannel.some((r) => r.channel === "unknown") && (
        <p className="xs muted">
          &quot;Không xác định&quot; là đơn thiếu kênh (dữ liệu cũ, lỗi nhập); không tự gán vào Facebook.
        </p>
      )}
    </section>
  );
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

/** Lợi nhuận gộp ước tính (giá vốn hiện tại của biến thể). Chưa có dòng nào có giá vốn thì nói rõ, không hiện 0 ₫. */
function ProfitKpi({
  profit,
  previous,
  vs,
}: {
  profit: SalesDashboardProfit;
  previous: SalesDashboardProfit | undefined;
  vs: string | undefined;
}) {
  const known = profit.linesWithCost > 0;
  const missing = profit.linesMissingCost > 0 ? ` · ${count(profit.linesMissingCost)} dòng chưa có giá vốn` : "";
  return (
    <Kpi
      label="Lợi nhuận gộp"
      value={known ? compactMoney(profit.grossProfit) : "—"}
      full={known ? vnd(profit.grossProfit) : undefined}
      money={known}
      sub={known ? `ước tính, giá vốn hiện tại${missing}` : "Chưa có giá vốn · nhập ở Sản phẩm"}
      delta={
        known && previous && previous.linesWithCost > 0 ? (
          <Delta cur={profit.grossProfit} prev={previous.grossProfit} vs={vs} />
        ) : undefined
      }
      cell={null}
    />
  );
}

function Overview({
  d,
  period,
  at,
  canTop,
  canStock,
  canBirthday,
  canCustomers,
  target,
  todo,
}: BodyProps & { todo: ReactNode }) {
  const completed: Cell["basis"] = "completed";
  const today = vnToday(at);
  const oneDay = period.from === period.to;
  // Kỳ trước chỉ tính tới cùng giờ (Task 636): nói rõ "so cùng giờ hôm qua".
  const vs = d.previous?.sameHourUntil === undefined ? undefined : "cùng giờ hôm qua";
  const pct = oneDay && target > 0 ? targetPercent(d.active.goodsAmount, target) : null;
  const goodsSub =
    `${count(d.active.orders)} đơn chưa hủy` +
    (pct === null ? "" : ` · mục tiêu ngày ${shortMoney(target)}: đạt ${String(pct)}%`);
  return (
    <>
      {todo}
      <div className="meta">
        <span>
          {periodText(period.from, period.to)} · tính theo <b>ngày lên đơn</b> · hủy, hoàn:{" "}
          <Link to={ordersReportHref(period)}>Báo cáo đơn</Link>
        </span>
        <span>
          Cập nhật lúc <b>{clockTime(at)}</b>
        </span>
      </div>

      <div className="dash-kpis">
        <StatTiles label="Số chính của kỳ">
          <Kpi
            label={period.from === today && oneDay ? "Doanh số hôm nay" : "Doanh số"}
            value={vnd(d.active.goodsAmount)}
            money
            featured
            sub={goodsSub}
            delta={<Delta cur={d.active.goodsAmount} prev={d.previous?.active.goodsAmount} vs={vs} />}
            extra={pct === null ? undefined : <TargetBar pct={pct} />}
            cell={orNone(d.active.orders, ACTIVE)}
          />
          <Kpi
            label="Đơn lên"
            value={count(d.placed.orders)}
            sub={`gồm ${count(d.cancelled.orders)} đơn đã hủy`}
            delta={<Delta cur={d.placed.orders} prev={d.previous?.placed.orders} vs={vs} />}
            cell={orNone(d.placed.orders, PLACED)}
          />
          {d.profit !== undefined && <ProfitKpi profit={d.profit} previous={d.previous?.profit} vs={vs} />}
          <Kpi
            label="Giá trị TB"
            value={d.avgGoodsAmount === null ? "—" : compactMoney(d.avgGoodsAmount)}
            full={d.avgGoodsAmount === null ? undefined : vnd(d.avgGoodsAmount)}
            money
            sub={d.avgGoodsAmount === null ? undefined : `doanh số ÷ ${count(d.active.orders)} đơn`}
            delta={
              d.avgGoodsAmount === null ? undefined : (
                <Delta cur={d.avgGoodsAmount} prev={d.previous?.avgGoodsAmount ?? undefined} vs={vs} />
              )
            }
            cell={orNone(d.active.orders, ACTIVE)}
          />
          {d.returnRate30 === undefined ? (
            <Kpi
              label="Tỷ lệ hoàn"
              value={returnRate(d)}
              sub={`${count(d.returned.orders)} hoàn / ${count(d.delivered.orders + d.returned.orders)} đơn đã xong`}
              cell={orNone(d.returned.orders, { metric: "returned", basis: completed })}
            />
          ) : (
            <Kpi
              label="Tỷ lệ hoàn 30 ngày"
              value={rateText(d.returnRate30.returned, d.returnRate30.delivered)}
              sub={`${count(d.returnRate30.returned)} hoàn / ${count(d.returnRate30.delivered + d.returnRate30.returned)} đơn đã xong`}
              delta={<PointsDelta rr={d.returnRate30} />}
              cell={null}
            />
          )}
        </StatTiles>
      </div>

      {d.placed.orders === 0 && (
        <EmptyState title={emptyText(period)} text="Đơn nháp chưa chốt không tính. Chọn kỳ khác để xem số cũ." />
      )}

      <div className="dash-g21">
        {d.byHour !== undefined && oneDay && (
          <section className="card">
            <HourChart
              rows={d.byHour}
              previous={d.previous?.byHour}
              upTo={period.to === today ? vnHour(at) : 23}
              labels={
                period.to === today ? { cur: "hôm nay", prev: "hôm qua" } : { cur: "ngày này", prev: "ngày trước" }
              }
            />
          </section>
        )}
        {d.byChannel.length > 0 && <ChannelShare d={d} />}
      </div>

      {/* Ba thẻ dưới: Sắp hết và Khách đáng chú ý là số hiện tại, chỉ khi đang xem hôm nay. */}
      {canTop && (
        <div className="dash-g3">
          <TopSellers day={period.from} today={today} />
          {period.from === today && canStock && <LowStockSellers today={today} />}
          {period.from === today && (canBirthday || canCustomers) && (
            <AttentionCustomers canBirthday={canBirthday} canCustomers={canCustomers} at={at} />
          )}
        </div>
      )}

      {d.byDay.length > 0 && (
        <div className="stack-sm">
          <h3>Theo ngày</h3>
          <DataTable<SalesDashboardDayRow>
            caption="Theo ngày"
            columns={dayColumns(d)}
            rows={d.byDay}
            rowKey={(r) => r.day}
          />
        </div>
      )}

      <CalcNote>
        <p className="small muted">Doanh số = tiền hàng sau giảm giá, chưa gồm ship; chưa phải doanh thu kế toán.</p>
        {d.byDay.length > 0 && (
          <p className="xs muted">
            Đơn chưa hủy, doanh số theo ngày lên đơn; thành công theo ngày hoàn tất. Thanh dài nhất = ngày có doanh số
            lớn nhất của kỳ.
          </p>
        )}
      </CalcNote>
    </>
  );
}

export function Dashboard() {
  // Đổi kỳ thì bỏ ô số đang mở (ngăn chi tiết thuộc kỳ cũ).
  const rp = useReportPeriod((next) => {
    writeCell(next, null);
  });
  const { sp, setSp, period, bad } = rp;
  const access = useReportAccess();
  // Chưa biết quyền (me đang tải) thì chưa gọi báo cáo; không có quyền xem doanh số thì chỉ có khối Việc cần làm (HV13).
  const canSales = access.known && access.can("report.sales.read");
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
  // Mục tiêu doanh số ngày (Cài đặt đơn, Task 700): đọc được thì dùng, không đọc được (thiếu order.read, lỗi) thì như
  // chưa đặt.
  // Cùng bộ nhớ với màn Cài đặt đơn: lưu ở đó thì Tổng quan thấy mục tiêu mới ngay.
  const settings = useOrderSettings(canSales && access.can("order.read"));

  const target = settings.data?.dailyRevenueTarget ?? 0;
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

  const showPanel = canSales && open !== null && rep.phase === "ready";
  return (
    <SalesReportPage
      title="Tổng quan"
      sub={canSales ? undefined : "Việc cần làm ngay của bạn."}
      rep={rep}
      exp={exp}
      periodBad={bad !== null}
      withActions={canSales}
    >
      <div className={showPanel ? "dd is-open" : "dd"}>
        <div className="rep-main stack">
          {/* Có quyền doanh số: khối này nằm dưới các số chính (trong Overview); ở đây chỉ khi chưa có số để hiện. */}
          {/* Chưa biết quyền (me đang tải) thì chưa vẽ: khối chỉ dựng một lần, ở đúng chỗ (Task 700). */}
          {access.known &&
            (!canSales || rep.phase === "error" || rep.phase === "background" || rep.phase === "failed") && (
              <TodoBlock />
            )}
          {canSales && (
            <>
              <ReportPeriodPicker rp={rp} disabled={loading} />
              <LoadingState active={loading} label="Đang tải số liệu…" kind="lines" rows={3} />
              {rep.phase === "error" && (
                <ErrorState message={rep.message ?? undefined} title="Không tải được báo cáo." onRetry={rep.reload} />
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
                    canBirthday={access.can("promotion.read")}
                    canCustomers={access.can("customer.read")}
                    target={target}
                    todo={<TodoBlock />}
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
    </SalesReportPage>
  );
}
