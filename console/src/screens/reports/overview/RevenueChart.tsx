// Biểu đồ Doanh thu theo thời gian (plan việc 2): 4 cách xem, 5 kỳ, ngày không có đơn là 0. Cách xem, kỳ nằm trên địa
// chỉ (?xem=…&ngay=…); cửa hàng theo ô Cửa hàng (?kho=…). Cột hôm nay màu chính, các kênh đậm nhạt khác nhau.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Settings, X } from "lucide-react";
import { Bar, BarStack, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceDot, XAxis, YAxis } from "recharts";
import { queryKey } from "../../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorBlock, Money, Section, formatCount } from "../../../shared/khung";
import { dayLabel, periodText } from "../format";
import { presetPeriod, previousRange, vnToday, weekday, type PeriodPreset } from "../period";
import { CHANNEL_ORDER, CHANNEL_TEXT, dayTotal, fillDays, shortMoney, type Channel, type Day } from "./overviewRules";
import { getSalesOverview } from "./pendingApi";

type View = "total" | "lines" | "bars" | "compare";

const VIEWS: readonly (readonly [View, string])[] = [
  ["total", "Biểu đồ đường: Tổng doanh thu"],
  ["lines", "Biểu đồ đường: Từng kênh bán"],
  ["bars", "Biểu đồ cột: Từng kênh bán"],
  ["compare", "Biểu đồ cột: Từng kênh bán, so sánh kỳ trước"],
];

const PERIODS: readonly (readonly [PeriodPreset, string])[] = [
  ["7d", "7 ngày"],
  ["14d", "14 ngày"],
  ["30d", "30 ngày"],
  ["last_month", "Tháng trước"],
  ["month", "Tháng này"],
];

/** Màu theo kênh, không theo thứ hạng. Màu chính (chart-1) để dành cho cột hôm nay. */
const COLOR: Readonly<Record<Channel, string>> = {
  manual: "var(--chart-2)",
  facebook: "var(--chart-3)",
  web: "var(--chart-4)",
  unknown: "var(--chart-6)",
};
/** Cột hôm nay: màu chính, mỗi kênh một độ đậm. */
const TODAY_OPACITY: Readonly<Record<Channel, number>> = { manual: 1, facebook: 0.75, web: 0.55, unknown: 0.4 };
const PREVIOUS_OPACITY = 0.35;

interface Row {
  day: Day;
  /** Ngày cùng vị trí của kỳ trước; chỉ có khi xem so sánh. */
  before: Day | undefined;
}

const dayMonth = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;

/** Cách xem và kỳ trên địa chỉ; thiếu hay sai thì cột từng kênh, 14 ngày. */
function useChartFilters() {
  const [sp, setSp] = useSearchParams();
  const view = VIEWS.find(([v]) => v === sp.get("xem"))?.[0] ?? "bars";
  const preset = PERIODS.find(([p]) => p === sp.get("ngay"))?.[0] ?? "14d";
  const today = vnToday(new Date());
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(sp);
    next.set(key, value);
    setSp(next, { replace: true });
  };
  return { view, today, period: presetPeriod(preset, today), stores: sp.getAll("kho"), set };
}

function useOverview(from: string, to: string, warehouseIds: string[], enabled: boolean) {
  const query = { from, to, warehouseIds };
  return useQuery({
    queryKey: queryKey("reports.overview.sales", query),
    queryFn: () => getSalesOverview(query),
    enabled,
  });
}

function Swatch({ color, opacity = 1 }: { color: string; opacity?: number }) {
  return <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ background: color, opacity }} />;
}

function Legend({ view, channels, today }: { view: View; channels: readonly Channel[]; today: boolean }) {
  const bars = view === "bars" || view === "compare";
  const items =
    view === "total"
      ? [{ name: "Tổng doanh thu", color: "var(--foreground-mid)", opacity: 1 }]
      : channels.map((c) => ({ name: CHANNEL_TEXT[c], color: COLOR[c], opacity: 1 }));
  if (today && (bars || view === "total")) items.push({ name: "Hôm nay", color: "var(--primary)", opacity: 1 });
  if (view === "compare") {
    items.push({ name: "Kỳ trước (cột nhạt)", color: "var(--chart-2)", opacity: PREVIOUS_OPACITY });
  }
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-mid">
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5">
          <Swatch color={i.color} opacity={i.opacity} />
          {i.name}
        </li>
      ))}
    </ul>
  );
}

/** Số của một ngày: tổng, từng kênh, và ngày tương ứng của kỳ trước. Dùng cho ô rê chuột và ô giữ số. */
function DayNumbers({ row, channels, today }: { row: Row; channels: readonly Channel[]; today: string }) {
  const total = dayTotal(row.day);
  const before = row.before === undefined ? undefined : dayTotal(row.before);
  return (
    <div className="flex flex-col gap-1.5 text-xs tabular-nums">
      <div className="text-small font-semibold text-foreground-mid">
        {weekday(row.day.date)}, {dayLabel(row.day.date)}
        {row.day.date === today && " (hôm nay)"}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <Money value={total.revenue} className="text-base font-semibold" />
        <span className="text-foreground-mid">{formatCount(total.orders)} đơn</span>
      </div>
      <ul className="flex flex-col gap-1">
        {channels.map((c) => (
          <li key={c} className="flex items-center gap-2">
            <Swatch color={COLOR[c]} />
            <span className="mr-auto pr-2">{CHANNEL_TEXT[c]}</span>
            <span className="text-foreground-mid">{formatCount(row.day.channels[c].orders)} đơn</span>
            <Money value={row.day.channels[c].revenue} className="min-w-24 text-right font-semibold" />
          </li>
        ))}
      </ul>
      {row.before !== undefined && before !== undefined && (
        <div className="flex flex-wrap justify-between gap-x-3 border-t pt-1.5 text-foreground-mid">
          <span>Kỳ trước, {dayLabel(row.before.date)}</span>
          <span>
            {formatCount(before.orders)} đơn · <Money value={before.revenue} className="font-semibold" />
          </span>
        </div>
      )}
    </div>
  );
}

function Plot({
  rows,
  view,
  channels,
  today,
  picked,
  onPick,
}: {
  rows: readonly Row[];
  view: View;
  channels: readonly Channel[];
  today: string;
  picked: string | undefined;
  onPick: (date: string) => void;
}) {
  const phone = useIsMobile();
  const bars = view === "bars" || view === "compare";
  const todayRow = rows.find((r) => r.day.date === today);
  const empty = rows.every((r) => dayTotal(r.day).orders === 0 && (r.before ? dayTotal(r.before).orders : 0) === 0);
  const value = (r: Row, date: "today" | "other", c: Channel) =>
    (r.day.date === today) === (date === "today") ? r.day.channels[c].revenue : null;
  return (
    // Bấm chuột không để lại khung xanh; dùng bàn phím (data-ban-phim) thì vẫn hiện.
    <ChartContainer
      config={{}}
      className="aspect-auto h-64 w-full cursor-pointer md:h-72 [html:not([data-ban-phim])_&_*:focus]:outline-hidden"
    >
      <ComposedChart
        data={[...rows]}
        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
        barCategoryGap={view === "compare" ? "12%" : "20%"}
        barGap={view === "compare" ? 0 : 4}
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey={(r: Row) => r.day.date}
          scale="band"
          tickFormatter={dayMonth}
          tickLine={false}
          axisLine={false}
          minTickGap={8}
          interval="preserveStartEnd"
        />
        <YAxis
          tickFormatter={shortMoney}
          tickLine={false}
          axisLine={false}
          width="auto"
          // Cả kỳ không có đơn vẫn có trục đọc được.
          domain={[0, empty ? 1_000_000 : "auto"]}
          allowDataOverflow={empty}
        />
        {/* Điện thoại không có chuột: chạm là giữ số ở ô dưới, không hiện thêm ô nổi. */}
        <ChartTooltip
          // Dạng cột không kẻ vạch con trỏ: nó đè lên giữa cột.
          cursor={bars ? false : { stroke: "var(--input)" }}
          content={({ active, activeIndex }) => {
            const row = rows[Number(activeIndex ?? Number.NaN)];
            if (phone || !active || row === undefined) return null;
            return (
              <div className="min-w-56 rounded-lg border bg-popover px-3 py-2 shadow-lg">
                <DayNumbers row={row} channels={channels} today={today} />
              </div>
            );
          }}
        />
        {view === "compare" && (
          <BarStack stackId="before" radius={[3, 3, 0, 0]}>
            {channels.map((c) => (
              <Bar
                key={c}
                stackId="before"
                dataKey={(r: Row) => r.before?.channels[c].revenue ?? 0}
                fill={COLOR[c]}
                fillOpacity={PREVIOUS_OPACITY}
                maxBarSize={16}
                isAnimationActive={false}
              />
            ))}
          </BarStack>
        )}
        {bars && (
          <BarStack stackId="now" radius={[4, 4, 0, 0]}>
            {channels.flatMap((c) =>
              (["other", "today"] as const).map((date) => (
                <Bar
                  key={`${c}-${date}`}
                  stackId="now"
                  dataKey={(r: Row) => value(r, date, c)}
                  fill={date === "today" ? "var(--primary)" : COLOR[c]}
                  fillOpacity={date === "today" ? TODAY_OPACITY[c] : 1}
                  stroke="var(--card)"
                  // Cột mảnh (so sánh, nhiều ngày) không kẻ viền, kẻo viền ăn hết cột.
                  strokeWidth={view === "compare" || rows.length > 14 ? 0 : 1}
                  maxBarSize={view === "compare" ? 16 : 32}
                  isAnimationActive={false}
                />
              )),
            )}
          </BarStack>
        )}
        {view === "lines" &&
          channels.map((c) => (
            <Line
              key={c}
              dataKey={(r: Row) => r.day.channels[c].revenue}
              stroke={COLOR[c]}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          ))}
        {view === "total" && (
          <Line
            dataKey={(r: Row) => dayTotal(r.day).revenue}
            stroke="var(--foreground-mid)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        )}
        {view === "total" && todayRow !== undefined && (
          <ReferenceDot
            x={today}
            y={dayTotal(todayRow.day).revenue}
            r={5}
            fill="var(--primary)"
            stroke="var(--card)"
            strokeWidth={2}
          />
        )}
        {/* Mỗi ngày một vùng bấm cao hết biểu đồ, nằm trên cùng: ngày 0 đơn vẫn bấm được, chạm lần đầu đúng ngày. */}
        {rows.map((r) => (
          <ReferenceArea
            key={r.day.date}
            x1={r.day.date}
            x2={r.day.date}
            zIndex={1000}
            // Mặc định recharts bỏ vùng ngày cuối khi mép lệch vì làm tròn (thấy ở điện thoại).
            ifOverflow="visible"
            fill="var(--muted-foreground)"
            fillOpacity={r.day.date === picked ? 0.12 : 0}
            onClick={() => {
              onPick(r.day.date);
            }}
          />
        ))}
      </ComposedChart>
    </ChartContainer>
  );
}

export function RevenueChart({ canOrders }: { canOrders: boolean }) {
  const f = useChartFilters();
  const { from, to } = f.period;
  const compare = f.view === "compare";
  const previous = previousRange(from, to);
  const now = useOverview(from, to, f.stores, true);
  const before = useOverview(previous.from, previous.to, f.stores, compare);
  const [pickedDate, setPicked] = useState<string>();

  const beforeDays = compare && before.data ? fillDays(before.data.days, previous.from, previous.to) : [];
  const rows: Row[] = now.data
    ? fillDays(now.data.days, from, to).map((day, i) => ({ day, before: beforeDays[i] }))
    : [];
  // Kênh chưa rõ chỉ hiện khi có số.
  const channels = CHANNEL_ORDER.filter(
    (c) => c !== "unknown" || rows.some((r) => r.day.channels[c].orders > 0 || (r.before?.channels[c].orders ?? 0) > 0),
  );
  const picked = rows.find((r) => r.day.date === pickedDate);
  const failed = now.isError ? now : compare && before.isError ? before : undefined;

  return (
    <Section title="Doanh thu theo thời gian" className="px-0 py-0">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <Select
          value={f.period.preset}
          onValueChange={(v) => {
            f.set("ngay", v);
          }}
        >
          <SelectTrigger aria-label="Số ngày của biểu đồ" className="w-36 data-[size=default]:h-9">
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
        <span className="text-xs text-foreground-mid tabular-nums max-md:order-last max-md:w-full">
          {periodText(from, to)}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon-lg" className="ml-auto" aria-label="Chọn cách xem biểu đồ">
              <Settings />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
            <DropdownMenuRadioGroup
              value={f.view}
              onValueChange={(v) => {
                f.set("xem", v);
              }}
            >
              {VIEWS.map(([v, text]) => (
                <DropdownMenuRadioItem key={v} value={v}>
                  {text}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {failed ? (
        <ErrorBlock
          error={failed.error}
          what="biểu đồ doanh thu"
          onRetry={() => {
            void now.refetch();
            if (compare) void before.refetch();
          }}
        />
      ) : now.isPending || (compare && before.isPending) ? (
        <div className="p-4" role="status" aria-label="Đang tải">
          <Skeleton className="h-64 w-full md:h-72" />
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-4">
          <Legend view={f.view} channels={channels} today={rows.some((r) => r.day.date === f.today)} />
          <Plot
            rows={rows}
            view={f.view}
            channels={channels}
            today={f.today}
            picked={picked?.day.date}
            onPick={setPicked}
          />
          {picked === undefined ? (
            <p className="text-xs text-muted-foreground">
              Bấm vào một ngày để giữ số của ngày đó{canOrders && " và mở danh sách đơn"}.
            </p>
          ) : (
            <div className="rounded-lg border bg-muted/50 p-3 md:max-w-md" aria-live="polite">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <DayNumbers row={picked} channels={channels} today={f.today} />
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Bỏ chọn ngày"
                  onClick={() => {
                    setPicked(undefined);
                  }}
                >
                  <X />
                </Button>
              </div>
              {canOrders && (
                <Button asChild variant="link" size="sm" className="mt-1 h-auto p-0 text-primary-strong">
                  <Link
                    to={`/don?${new URLSearchParams({ createdFrom: picked.day.date, createdTo: picked.day.date, orderType: "ship" }).toString()}`}
                  >
                    Xem đơn ngày {dayMonth(picked.day.date)}
                  </Link>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
