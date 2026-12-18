// Phần tóm tắt trên bảng của Báo cáo đơn (Task 591; mockup ux-2911/man-chinh.html mục 10): ô số có so kỳ trước (▲▼) rồi
// biểu đồ cột doanh số theo dòng của bảng (SVG thuần). Số kỳ này lấy từ dòng Tổng của chính báo cáo. API chưa có trường
// "kỳ trước" cho báo cáo đơn nên màn gọi lại cùng API cho kỳ liền trước cùng độ dài, cùng cơ sở và bộ lọc, nhóm theo
// kênh cho nhẹ (QĐ-591-a). Kỳ trước lỗi hay chạy nền thì ô không có ▲▼, không chặn bảng.
import { useQuery } from "@tanstack/react-query";
import {
  getSalesOrdersReport,
  type GetSalesOrdersReportData,
  type SalesOrdersReport,
  type SalesOrdersRow,
} from "../../api";
import { unwrap } from "../../app/errors";
import { StatTile, StatTiles } from "../../ui";
import { queryKey } from "../../app/queryClient";
import { Delta, deltaText } from "./Delta";
import { shortMoney, useWidth } from "./HourChart";
import { count, vnd } from "./format";
import { previousRange } from "./period";
import { groupLabel, isOrdersReport } from "./salesTables";

export const MAX_BARS = 31;

type Params = GetSalesOrdersReportData["query"];

interface Tile {
  label: string;
  value: string;
  money?: boolean;
  cur: number;
  prev: number | undefined;
  badUp?: boolean;
  /** Ô tô vàng khi số > 0 (hoàn: cần chú ý, không gấp). */
  attention?: boolean;
}

function tiles(t: SalesOrdersRow, p: SalesOrdersRow | undefined): Tile[] {
  if (t.placed === null) {
    // Cơ sở ngày hoàn tất: tập là đơn giao xong hay hoàn trong kỳ; không có đơn lên, hủy.
    return [
      { label: "Số đơn", value: count(t.orders), cur: t.orders, prev: p?.orders },
      {
        label: "Doanh số (đơn giao xong)",
        value: vnd(t.goodsAmount),
        money: true,
        cur: t.goodsAmount,
        prev: p?.goodsAmount,
      },
      ...outcomeTiles(t, p),
    ];
  }
  return [
    { label: "Đơn lên", value: count(t.placed), cur: t.placed, prev: p?.placed ?? undefined },
    { label: "Doanh số", value: vnd(t.goodsAmount), money: true, cur: t.goodsAmount, prev: p?.goodsAmount },
    ...outcomeTiles(t, p),
  ];
}

/** Hai ô cuối chung cho cả hai cơ sở ngày: giao xong và hoàn. */
function outcomeTiles(t: SalesOrdersRow, p: SalesOrdersRow | undefined): Tile[] {
  return [
    { label: "Thành công", value: count(t.delivered), cur: t.delivered, prev: p?.delivered },
    {
      label: "Hoàn",
      value: count(t.returned),
      cur: t.returned,
      prev: p?.returned,
      badUp: true,
      attention: t.returned > 0,
    },
  ];
}

/** Kỳ trước của cùng báo cáo; null khi chưa có, lỗi hay chạy nền. */
function usePrevious(params: Params): SalesOrdersRow | null {
  const range = previousRange(params.from, params.to);
  const query = { ...params, ...range, groupBy: "channel" as const };
  const q = useQuery({
    queryKey: queryKey("report.orders_previous", query),
    queryFn: async () => {
      const r = await unwrap(getSalesOrdersReport({ query }));
      return isOrdersReport(r) ? r : null;
    },
    retry: false,
    // Luôn lấy lại khi khối dựng lại: bấm Tải lại làm kỳ này tải lại và khối dựng lại, nên kỳ trước không giữ số cũ.
    staleTime: 0,
    refetchOnMount: "always",
  });
  return q.data?.totals ?? null;
}

export function OrdersSummary({ d, params }: { d: SalesOrdersReport; params: Params }) {
  const prev = usePrevious(params);
  const list = tiles(d.totals, prev ?? undefined);
  const isFlat = (t: Tile) => deltaText(t.cur, t.prev)?.tone === "flat";
  // "= kỳ trước" lặp ở nhiều ô thì gom thành một chú thích chung dưới hàng ô.
  const mergeFlat = list.filter(isFlat).length >= 2;
  return (
    <section className="stack" aria-label="Tóm tắt kỳ">
      <StatTiles label="Số của kỳ">
        {list.map((t) => (
          <StatTile
            key={t.label}
            label={t.label}
            attention={t.attention === true}
            value={t.money === true ? <span className="money">{t.value}</span> : t.value}
            delta={
              mergeFlat && isFlat(t) ? undefined : (
                <Delta cur={t.cur} prev={t.prev} {...(t.badUp === true ? { badUp: true } : {})} />
              )
            }
          />
        ))}
      </StatTiles>
      {mergeFlat && <p className="xs muted">Ô không có mũi tên ▲▼ là bằng kỳ trước.</p>}
      <OrdersFlow t={d.totals} />
      <BarChart d={d} />
    </section>
  );
}

const pct = (n: number, of: number) => (of <= 0 ? "—" : `${String(Math.round((n * 100) / of))}%`);

/** "Đơn đi tới đâu" (ux-1612, chủ shop chốt 16/12): đơn lên → không hủy → đã gửi hãng → giao xong / hoàn / chưa xong,
 * từ dòng Tổng. Chỉ cơ sở ngày lên đơn (ngày hoàn tất không có đơn lên, hủy). "Đã gửi hãng" (Task 701) là số của máy
 * chủ (shipped); kết quả cũ đã lưu không có số này thì không có bước đó và giao xong, hoàn tính trên đơn không hủy. */
function OrdersFlow({ t }: { t: SalesOrdersRow }) {
  if (t.placed === null || t.active === null || t.placed === 0) return null;
  const open = Math.max(0, t.active - t.delivered - t.returned);
  const sent = t.shipped;
  const base = sent ?? t.active;
  const of = sent === undefined ? "đơn không hủy" : "đơn đã gửi";
  const steps: { label: string; n: number; sub: string; tone?: "ok" | "warn" }[] = [
    { label: "Đơn lên", n: t.placed, sub: "100%" },
    { label: "Không hủy", n: t.active, sub: `${pct(t.active, t.placed)} · ${count(t.cancelled ?? 0)} hủy` },
    ...(sent === undefined ? [] : [{ label: "Đã gửi hãng", n: sent, sub: pct(sent, t.placed) }]),
    { label: "Giao thành công", n: t.delivered, sub: `${pct(t.delivered, base)} ${of}`, tone: "ok" },
    { label: "Hoàn về shop", n: t.returned, sub: `${pct(t.returned, base)} ${of}`, tone: "warn" },
    { label: "Chưa xong", n: open, sub: "đang chuyển, chờ gửi" },
  ];
  return (
    <section className="rp-flow" aria-label="Đơn đi tới đâu">
      <h2 className="rp-flow-h">Đơn đi tới đâu</h2>
      <ol>
        {steps.map((x) => (
          <li key={x.label} className={x.tone === undefined ? undefined : `rp-flow-${x.tone}`}>
            <span className="small muted">{x.label}</span>
            <b className="num">{count(x.n)}</b>
            <span className="xs muted">{x.sub}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

const H = 180;
const Y_TOP = 24;
const Y_BASE = 148;

/** Cột doanh số mỗi dòng của bảng, từ 2 tới 31 dòng; dòng 0 đồng vẫn có cột mảnh để thấy ngày/nhóm đó có mặt. Cột màu
 * chàm như nút chính (ux-1612 chủ shop chốt thêm màu cho báo cáo), số doanh số gọn trên đầu cột khi đủ chỗ, tên dưới chân cột. */
function BarChart({ d }: { d: SalesOrdersReport }) {
  if (d.rows.length < 2 || d.rows.length > MAX_BARS) return null;
  return <Bars d={d} />;
}

/** Vẽ đúng bề ngang khung đo được (không co cả hình), nên chữ SVG giữ cỡ 12 trên điện thoại. */
function Bars({ d }: { d: SalesOrdersReport }) {
  const { ref, w: W } = useWidth();
  const rows = d.rows;
  const max = Math.max(1, ...rows.map((r) => r.goodsAmount));
  const slot = (W - 40) / rows.length;
  const w = Math.min(40, slot * 0.6);
  // Cột hẹp: chỉ ghi tên mỗi k cột để chữ cỡ 12 không đè nhau.
  const step = slot >= 40 ? 1 : Math.ceil(40 / slot);
  const room = Math.max(4, Math.floor((slot * step) / 7));
  const label = (s: string) => (s.length > room ? `${s.slice(0, room - 1)}…` : s);
  const showValues = slot >= 44;
  return (
    <div className="rp-chart" ref={ref}>
      <svg
        viewBox={`0 0 ${String(W)} ${String(H)}`}
        width="100%"
        height={H}
        role="img"
        aria-label={`Biểu đồ cột doanh số theo ${groupLabel(d.groupBy)}`}
      >
        <line x1="20" y1={Y_BASE} x2={W - 20} y2={Y_BASE} stroke="var(--rule)" strokeWidth="1" />
        <g>
          {rows.map((r, i) => {
            const h = r.goodsAmount <= 0 ? 3 : Math.max(3, ((Y_BASE - Y_TOP) * r.goodsAmount) / max);
            return (
              <rect
                key={r.key}
                data-bar=""
                x={20 + i * slot + (slot - w) / 2}
                y={Y_BASE - h}
                width={w}
                height={h}
                rx="2"
                fill={r.goodsAmount <= 0 ? "var(--rule)" : "var(--primary)"}
              >
                <title>{`${r.label}: ${vnd(r.goodsAmount)}`}</title>
              </rect>
            );
          })}
        </g>
        {showValues && (
          <g fontSize="12" fill="var(--ink)" fontFamily="sans-serif" textAnchor="middle" fontWeight="600">
            {rows.map((r, i) => {
              const h = r.goodsAmount <= 0 ? 3 : Math.max(3, ((Y_BASE - Y_TOP) * r.goodsAmount) / max);
              return (
                <text key={r.key} x={20 + i * slot + slot / 2} y={Y_BASE - h - 6}>
                  {r.goodsAmount <= 0 ? "0" : shortMoney(r.goodsAmount)}
                </text>
              );
            })}
          </g>
        )}
        <g fontSize="12" fill="var(--muted-foreground)" fontFamily="sans-serif" textAnchor="middle">
          {rows.map((r, i) =>
            i % step === 0 ? (
              <text key={r.key} x={20 + i * slot + slot / 2} y={H - 10}>
                {label(r.label)}
              </text>
            ) : null,
          )}
        </g>
      </svg>
    </div>
  );
}
