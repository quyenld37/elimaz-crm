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
import { Delta } from "./Delta";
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
      { label: "Thành công", value: count(t.delivered), cur: t.delivered, prev: p?.delivered },
      { label: "Hoàn", value: count(t.returned), cur: t.returned, prev: p?.returned, badUp: true },
    ];
  }
  return [
    { label: "Đơn lên", value: count(t.placed), cur: t.placed, prev: p?.placed ?? undefined },
    { label: "Doanh số", value: vnd(t.goodsAmount), money: true, cur: t.goodsAmount, prev: p?.goodsAmount },
    { label: "Thành công", value: count(t.delivered), cur: t.delivered, prev: p?.delivered },
    { label: "Hoàn", value: count(t.returned), cur: t.returned, prev: p?.returned, badUp: true },
    {
      label: "Hủy",
      value: count(t.cancelled ?? 0),
      cur: t.cancelled ?? 0,
      prev: p?.cancelled ?? undefined,
      badUp: true,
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
  return (
    <section className="stack-sm" aria-label="Tóm tắt kỳ">
      <StatTiles label="Số của kỳ">
        {tiles(d.totals, prev ?? undefined).map((t) => (
          <StatTile
            key={t.label}
            label={t.label}
            value={t.money === true ? <span className="money">{t.value}</span> : t.value}
            delta={<Delta cur={t.cur} prev={t.prev} {...(t.badUp === true ? { badUp: true } : {})} />}
          />
        ))}
      </StatTiles>
      <BarChart d={d} />
    </section>
  );
}

const W = 700;
const H = 150;
const Y_TOP = 20;
const Y_BASE = 128;

/** Cột doanh số mỗi dòng của bảng, từ 2 tới 31 dòng; dòng 0 đồng vẫn có cột mảnh để thấy ngày/nhóm đó có mặt. */
function BarChart({ d }: { d: SalesOrdersReport }) {
  const rows = d.rows;
  if (rows.length < 2 || rows.length > MAX_BARS) return null;
  const max = Math.max(1, ...rows.map((r) => r.goodsAmount));
  const slot = (W - 40) / rows.length;
  const w = Math.min(50, slot * 0.6);
  const label = (s: string) => (s.length > 10 ? `${s.slice(0, 9)}…` : s);
  return (
    <svg
      viewBox={`0 0 ${String(W)} ${String(H)}`}
      width="100%"
      height={H}
      role="img"
      aria-label={`Biểu đồ cột doanh số theo ${groupLabel(d.groupBy)}`}
    >
      <g fill="var(--ink)">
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
              fill={r.goodsAmount <= 0 ? "var(--rule)" : "var(--ink)"}
            >
              <title>{`${r.label}: ${vnd(r.goodsAmount)}`}</title>
            </rect>
          );
        })}
      </g>
      <g fontSize="11" fill="var(--muted)" fontFamily="sans-serif" textAnchor="middle">
        {rows.map((r, i) => (
          <text key={r.key} x={20 + i * slot + slot / 2} y={H - 8}>
            {label(r.label)}
          </text>
        ))}
      </g>
    </svg>
  );
}
