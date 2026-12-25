// Khối Kênh bán (plan việc 1): trên là bốn số tổng của kỳ, dưới là từng kênh; mỗi số kèm % so kỳ trước. Thiếu quyền giá
// vốn thì ẩn Lợi nhuận, %DT. Ads khóa, tắt sẵn trong nút Cột. Cửa hàng và kỳ nằm trên địa chỉ (?kho=…&ky=…). Khối hẹp hơn bảng: mỗi kênh một dòng gọn, bấm mở thêm.
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowDown, ArrowUp, ChevronDown, Lock } from "lucide-react";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  ColumnMenu,
  ErrorBlock,
  LoadingLines,
  Money,
  Section,
  formatCount,
  useColumns,
  type ColumnSpec,
  type Columns,
} from "../../../shared/khung";
import { periodText } from "../format";
import { useReportWarehouses } from "../inventoryData";
import { parsePeriod, presetPeriod, vnToday, writePeriod, type Period, type PeriodPreset } from "../period";
import {
  CHANNEL_COLOR,
  CHANNEL_ORDER,
  CHANNEL_TEXT,
  averageOrder,
  changePct,
  oneDecimal,
  profitPct,
  share,
} from "./overviewRules";
import { loadSalesOverview } from "./overviewApi";
import type { SalesOverview, Trio } from "./pendingApi";

/** 9 kỳ như Nhanh, mỗi hàng ba. */
const PERIODS: readonly (readonly [PeriodPreset, string])[] = [
  ["yesterday", "Hôm qua"],
  ["today", "Hôm nay"],
  ["7d", "7 ngày"],
  ["last_week", "Tuần trước"],
  ["week", "Tuần này"],
  ["14d", "14 ngày"],
  ["last_month", "Tháng trước"],
  ["month", "Tháng này"],
  ["30d", "30 ngày"],
];

type ColumnId = "channel" | "revenue" | "share" | "orders" | "average" | "items" | "profit" | "margin" | "ads";

// Tổng 770px, thêm SP/đơn là 860px: vừa cột trái của màn 1512.
const COLUMNS: readonly ColumnSpec<ColumnId>[] = [
  { id: "channel", label: "Kênh bán", width: 110, flex: true, locked: true },
  { id: "revenue", label: "Doanh thu", width: 140 },
  { id: "share", label: "Tỷ trọng", width: 120 },
  { id: "orders", label: "Số đơn", width: 80 },
  { id: "average", label: "GTTB", width: 110 },
  { id: "items", label: "SP/đơn", width: 90, optional: true },
  { id: "profit", label: "Lợi nhuận", width: 140 },
  { id: "margin", label: "%DT", width: 70 },
  { id: "ads", label: "Ads", width: 70, optional: true },
];
const COLUMNS_NO_COST = COLUMNS.filter((c) => c.id !== "profit" && c.id !== "margin");

interface Line {
  key: string;
  name: string;
  color: string;
  now: Trio;
  previous: Trio;
  /** Tỷ trọng doanh thu trong cả bảng. */
  share: number | null;
  /** Danh sách đơn lọc sẵn kênh và kỳ. */
  to?: string;
}

function channelLines(data: SalesOverview, canOrders: boolean): Line[] {
  return CHANNEL_ORDER.flatMap((channel) => {
    const row = data.channels.find((c) => c.channel === channel);
    // Kênh chưa rõ chỉ hiện khi có số.
    if (row === undefined || (channel === "unknown" && row.now.orders === 0 && row.previous.orders === 0)) return [];
    const to =
      canOrders && channel !== "unknown"
        ? `/don?${new URLSearchParams({ channel, createdFrom: data.from, createdTo: data.to, orderType: "ship" }).toString()}`
        : undefined;
    return [
      {
        key: channel,
        name: CHANNEL_TEXT[channel],
        color: CHANNEL_COLOR[channel],
        now: row.now,
        previous: row.previous,
        share: share(row.now.revenue, data.total.now.revenue),
        ...(to === undefined ? {} : { to }),
      },
    ];
  });
}

/** Mũi tên và % so kỳ trước; chưa có kỳ trước thì "—". */
function Change({ now, previous }: { now: number | null; previous: number | null }) {
  const pct = now === null || previous === null ? null : changePct(now, previous);
  if (pct === null) return <span className="text-muted-foreground">—</span>;
  const Arrow = pct > 0 ? ArrowUp : ArrowDown;
  return (
    <span
      className={cn(
        "inline-flex items-baseline gap-0.5 text-small font-bold",
        pct > 0 ? "text-up" : pct < 0 ? "text-st-red-fg" : "text-muted-foreground",
      )}
    >
      {pct !== 0 && (
        <Arrow className="size-3.5 self-center" strokeWidth={2.75} aria-label={pct > 0 ? "Tăng" : "Giảm"} />
      )}
      {oneDecimal(Math.abs(pct))}%
    </span>
  );
}

const perOrder = (t: Trio) => (t.orders === 0 ? null : t.items / t.orders);
const averageOf = (t: Trio) => averageOrder(t.revenue, t.orders);
const profitOf = (t: Trio) => t.profit ?? null;

type MetricId = "revenue" | "orders" | "average" | "items" | "profit";

/** Số của một ô và % so kỳ trước của nó. */
function metric(id: MetricId, l: { now: Trio; previous: Trio }): { value: ReactNode; change: ReactNode } {
  const money = (of: (t: Trio) => number | null) => {
    const v = of(l.now);
    return {
      value: v === null ? "—" : <Money value={v} {...(v < 0 ? { className: "text-st-red-fg" } : {})} />,
      change: <Change now={v} previous={of(l.previous)} />,
    };
  };
  switch (id) {
    case "revenue":
      return money((t) => t.revenue);
    case "average":
      return money(averageOf);
    case "profit":
      return money(profitOf);
    case "orders":
      return {
        value: formatCount(l.now.orders),
        change: <Change now={l.now.orders} previous={l.previous.orders} />,
      };
    case "items": {
      const v = perOrder(l.now);
      return {
        value: v === null ? "—" : oneDecimal(v),
        change: <Change now={v} previous={perOrder(l.previous)} />,
      };
    }
  }
}

function marginText(t: Trio): string {
  const pct = profitPct(t);
  return pct === null ? "—" : `${oneDecimal(pct)}%`;
}

/** Một ô của dải số tổng. */
function Stat({ label, value, note, half }: { label: string; value: ReactNode; note: ReactNode; half?: boolean }) {
  return (
    // Khối hẹp: Doanh thu, Lợi nhuận mỗi số một hàng; Số đơn, GTTB chung một hàng.
    <div className={cn("grow bg-card px-4 py-3 @min-[770px]:basis-auto", half === true ? "basis-[40%]" : "basis-full")}>
      <dt className="text-small text-foreground-mid">{label}</dt>
      <dd>
        <div className="text-big font-bold tracking-tight whitespace-nowrap tabular-nums">{value}</div>
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-foreground-mid tabular-nums">{note}</div>
      </dd>
    </div>
  );
}

/** Tổng của kỳ: bốn số to, nhìn một lần là biết bán được bao nhiêu, lãi bao nhiêu. */
function Totals({ data, canCost }: { data: SalesOverview; canCost: boolean }) {
  const { total } = data;
  const stat = (id: MetricId, label: string) => {
    const m = metric(id, total);
    return <Stat label={label} value={m.value} note={m.change} half={id !== "revenue"} />;
  };
  const profit = metric("profit", total);
  const missing = total.now.missingCost ?? 0;
  return (
    // Kẻ ngăn là nền lộ qua khe 1px: số quá dài thì ô xuống dòng mà kẻ vẫn đúng.
    <dl className="flex flex-wrap gap-px border-b bg-border">
      {stat("revenue", "Doanh thu")}
      {canCost && (
        <Stat
          label="Lợi nhuận"
          value={
            total.now.profit === null ? (
              <span className="text-base font-semibold text-muted-foreground">Chưa có giá vốn</span>
            ) : (
              profit.value
            )
          }
          note={
            total.now.profit === null ? null : (
              <>
                {profit.change}
                <span>{marginText(total.now)} doanh thu</span>
                {missing > 0 && <span>{formatCount(missing)} dòng chưa có giá vốn</span>}
              </>
            )
          }
        />
      )}
      {stat("orders", "Số đơn")}
      {stat("average", "GTTB")}
    </dl>
  );
}

function ChannelName({ line }: { line: Line }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="size-2.5 shrink-0 rounded-full" style={{ background: line.color }} aria-hidden />
      {line.to === undefined ? (
        <span className="font-semibold">{line.name}</span>
      ) : (
        <Link to={line.to} className="font-semibold text-primary-strong hover:underline">
          {line.name}
        </Link>
      )}
    </span>
  );
}

/** Thanh tỷ trọng doanh thu, cùng màu kênh trên biểu đồ. */
function ShareBar({ line }: { line: Line }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full rounded-full" style={{ width: `${String(line.share ?? 0)}%`, background: line.color }} />
      </div>
      <span className="w-8 text-right text-xs font-semibold tabular-nums">
        {line.share === null ? "—" : `${String(Math.round(line.share))}%`}
      </span>
    </div>
  );
}

function cell(id: ColumnId, l: Line): ReactNode {
  switch (id) {
    case "channel":
      return <ChannelName line={l} />;
    case "share":
      return <ShareBar line={l} />;
    case "margin":
      return <span className="text-sm font-semibold tabular-nums">{marginText(l.now)}</span>;
    case "ads":
      return <Lock aria-label="Đang khóa" className="ml-auto size-3.5 text-muted-foreground" />;
    default: {
      const m = metric(id, l);
      return (
        <div className="whitespace-nowrap tabular-nums">
          <div className="text-sm font-semibold">{m.value}</div>
          <div className="text-xs">{m.change}</div>
        </div>
      );
    }
  }
}

function Rows({
  lines,
  columns: c,
  measure,
}: {
  lines: Line[];
  columns: Columns<ColumnId>;
  measure: Columns<ColumnId>["measure"];
}) {
  return (
    <div ref={measure}>
      <Table className="border-separate border-spacing-0" style={{ minWidth: c.total }}>
        <TableHeader>
          <TableRow className="bg-muted hover:bg-muted">
            {c.shown.map((col) => (
              <TableHead
                key={col.id}
                style={{ ...col.style, width: col.width }}
                className={cn(
                  "border-b text-small font-semibold text-foreground-mid",
                  col.id === "channel" ? "pl-4" : col.id === "share" ? "" : "text-right last:pr-4",
                  col.className,
                )}
              >
                {col.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((l) => (
            <TableRow key={l.key} className="bg-card hover:bg-muted">
              {c.shown.map((col) => (
                <TableCell
                  key={col.id}
                  style={col.style}
                  className={cn(
                    "border-b py-3 align-middle",
                    col.id === "channel" ? "pl-4" : col.id === "share" ? "" : "text-right last:pr-4",
                    col.className,
                  )}
                >
                  {cell(col.id, l)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Khối hẹp: mỗi kênh một nhóm, đủ số ngay, không phải bấm mở. */
function CompactList({ lines, columns: c }: { lines: Line[]; columns: Columns<ColumnId> }) {
  return (
    <ul className="divide-y">
      {lines.map((l) => (
        <li key={l.key} className="flex flex-col gap-2 px-4 py-3">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <ChannelName line={l} />
            <span className="flex items-baseline gap-2">
              <span className="text-xs">{metric("revenue", l).change}</span>
              <span className="font-semibold">{metric("revenue", l).value}</span>
            </span>
          </div>
          <ShareBar line={l} />
          <dl className="flex flex-wrap justify-between gap-x-4 gap-y-2 tabular-nums">
            {(["orders", "average", "items", "profit"] as const)
              .filter((id) => c.has(id))
              .map((id) => (
                <div key={id}>
                  <dt className="text-xs text-foreground-mid">{COLUMNS.find((s) => s.id === id)?.label}</dt>
                  <dd className="text-sm font-semibold whitespace-nowrap">
                    {metric(id, l).value}
                    {id === "profit" && c.has("margin") && profitPct(l.now) !== null && (
                      <span className="text-xs font-normal text-foreground-mid"> ({marginText(l.now)})</span>
                    )}
                  </dd>
                </div>
              ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}

/** Ô Cửa hàng: tích nhiều kho; không tích gì là tất cả. */
function StorePicker({ chosen, onChange }: { chosen: readonly string[]; onChange: (ids: string[]) => void }) {
  const stores = useReportWarehouses();
  const list = stores.data ?? [];
  const text =
    chosen.length === 0
      ? "Tất cả cửa hàng"
      : chosen.length === 1
        ? (list.find((w) => w.id === chosen[0])?.name ?? "1 cửa hàng")
        : `${formatCount(chosen.length)} cửa hàng`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="lg"
          className="max-w-56 min-w-0 justify-between max-md:w-full max-md:max-w-none"
        >
          <span className="truncate">{text}</span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {stores.isError ? (
          <div className="p-2 text-sm">
            Chưa tải được cửa hàng.{" "}
            <Button variant="link" size="sm" onClick={() => void stores.refetch()}>
              Thử lại
            </Button>
          </div>
        ) : (
          list.map((w) => (
            <DropdownMenuCheckboxItem
              key={w.id}
              checked={chosen.includes(w.id)}
              onSelect={(e) => {
                e.preventDefault();
              }}
              onCheckedChange={(on) => {
                onChange(on ? [...chosen, w.id] : chosen.filter((x) => x !== w.id));
              }}
            >
              {w.name}
            </DropdownMenuCheckboxItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function useFilters() {
  const [sp, setSp] = useSearchParams();
  const today = vnToday(new Date());
  const parsed = parsePeriod(sp, today);
  // Địa chỉ mang kỳ bảng này không có (tùy chọn ngày) thì về Hôm nay.
  const period = PERIODS.some(([p]) => p === parsed.preset) ? parsed : presetPeriod("today", today);
  const change = (edit: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(sp);
    edit(next);
    setSp(next, { replace: true });
  };
  return {
    today,
    period,
    stores: sp.getAll("kho"),
    setPeriod: (p: Period) => {
      change((next) => {
        writePeriod(next, p);
      });
    },
    setStores: (ids: string[]) => {
      change((next) => {
        next.delete("kho");
        for (const id of ids) next.append("kho", id);
      });
    },
  };
}

export function ChannelTable({
  canStores,
  canOrders,
  canCost,
}: {
  canStores: boolean;
  canOrders: boolean;
  canCost: boolean;
}) {
  const f = useFilters();
  const query = { from: f.period.from, to: f.period.to, warehouseIds: f.stores };
  const data = useQuery({
    queryKey: queryKey("reports.overview.sales", query),
    queryFn: () => loadSalesOverview(query),
  });
  // Máy chủ chưa trả lợi nhuận (TQ-4) thì ẩn như người thiếu quyền, không bày cột trống.
  const showProfit = canCost && (data.data === undefined || data.data.total.now.profit !== undefined);
  const columns = useColumns("crm.tong-quan.kenh", showProfit ? COLUMNS : COLUMNS_NO_COST);
  return (
    <Section title="Kênh bán" className="px-0 py-0">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        {canStores && <StorePicker chosen={f.stores} onChange={f.setStores} />}
        <Select
          value={f.period.preset}
          onValueChange={(v) => {
            const next = PERIODS.find(([p]) => p === v);
            if (next !== undefined) f.setPeriod(presetPeriod(next[0], f.today));
          }}
        >
          <SelectTrigger aria-label="Kỳ" className="w-36 data-[size=default]:h-9 max-md:flex-1">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            {PERIODS.map(([p, text]) => (
              <SelectItem key={p} value={p}>
                {text}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-foreground-mid tabular-nums max-lg:order-last max-lg:w-full">
          {periodText(f.period.from, f.period.to)}
        </span>
        <div className="ml-auto">
          <ColumnMenu c={columns} />
        </div>
      </div>
      {data.isPending ? (
        <div className="p-4">
          <LoadingLines n={6} />
        </div>
      ) : data.isError ? (
        <ErrorBlock error={data.error} what="bảng Kênh bán" onRetry={() => void data.refetch()} />
      ) : (
        // 770px là bề rộng bảng ở các cột mặc định. Theo bề rộng của khối: tablet còn menu trái cũng không đủ chỗ.
        <div className="@container">
          <Totals data={data.data} canCost={showProfit} />
          <div className="@min-[770px]:hidden">
            <CompactList lines={channelLines(data.data, canOrders)} columns={columns} />
          </div>
          <div className="hidden @min-[770px]:block">
            <Rows lines={channelLines(data.data, canOrders)} columns={columns} measure={columns.measure} />
          </div>
        </div>
      )}
      <p className="border-t px-4 py-3 text-xs text-muted-foreground">
        Tính mọi đơn giao hàng tạo trong kỳ, kể cả đơn đã hủy hoặc hoàn. Mũi tên: so với kỳ liền trước.
        {showProfit && " Lợi nhuận = Doanh thu trừ giá vốn; %DT = Lợi nhuận chia Doanh thu."}
      </p>
    </Section>
  );
}
