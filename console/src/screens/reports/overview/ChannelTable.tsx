// Bảng Kênh bán (plan việc 1): dòng Tổng, dòng Đơn hàng mở ra từng kênh; mỗi số kèm % so kỳ trước. Ads, Lợi nhuận, %DT
// khóa. Cửa hàng và kỳ nằm trên địa chỉ (?kho=…&ky=…). Khối hẹp hơn bảng: mỗi kênh một dòng gọn, bấm mở thêm.
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Lock } from "lucide-react";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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
import { CHANNEL_ORDER, CHANNEL_TEXT, averageOrder, changePct, oneDecimal, share } from "./overviewRules";
import { getSalesOverview, type SalesOverview, type Trio } from "./pendingApi";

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

type ColumnId = "channel" | "revenue" | "orders" | "average" | "items" | "ads" | "profit" | "margin";

const COLUMNS: readonly ColumnSpec<ColumnId>[] = [
  { id: "channel", label: "Kênh bán", width: 130, flex: true, locked: true },
  { id: "revenue", label: "Doanh thu", width: 180 },
  { id: "orders", label: "Số đơn", width: 140 },
  { id: "average", label: "GTTB", width: 140 },
  { id: "items", label: "SL SP trung bình", width: 130, optional: true },
  { id: "ads", label: "Ads", width: 72 },
  { id: "profit", label: "Lợi nhuận", width: 96 },
  { id: "margin", label: "%DT", width: 72 },
];

const LOCKED_COLUMNS: readonly ColumnId[] = ["ads", "profit", "margin"];

interface Line {
  key: string;
  name: string;
  now: Trio;
  previous: Trio;
  /** Tổng của bảng, để tính tỷ trọng. */
  total: Trio;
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
    const line = { key: channel, name: CHANNEL_TEXT[channel], now: row.now, previous: row.previous };
    return [{ ...line, total: data.total.now, ...(to === undefined ? {} : { to }) }];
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
        "inline-flex items-baseline gap-0.5 font-semibold",
        pct > 0 ? "text-st-green-fg" : pct < 0 ? "text-st-red-fg" : "text-muted-foreground",
      )}
    >
      {pct !== 0 && <Arrow className="size-3 self-center" aria-label={pct > 0 ? "Tăng" : "Giảm"} />}
      {oneDecimal(Math.abs(pct))}%
    </span>
  );
}

/** Một số: giá trị, dòng dưới là % so kỳ trước và tỷ trọng. */
function Metric({
  value,
  change,
  part,
  big,
}: {
  value: ReactNode;
  change: ReactNode;
  part?: number | null;
  big: boolean;
}) {
  return (
    <div className="whitespace-nowrap tabular-nums">
      <div className={big ? "text-big font-bold tracking-tight" : "text-sm font-semibold"}>{value}</div>
      <div className="text-xs">
        {change}
        {part !== undefined && part !== null && <span className="text-foreground-mid"> · {oneDecimal(part)}%</span>}
      </div>
    </div>
  );
}

function Locked() {
  return <Lock aria-label="Đang khóa" className="ml-auto size-3.5 text-muted-foreground" />;
}

function metric(id: ColumnId, l: Line, big: boolean): ReactNode {
  const { now, previous, total } = l;
  switch (id) {
    case "revenue":
      return (
        <Metric
          big={big}
          value={<Money value={now.revenue} />}
          change={<Change now={now.revenue} previous={previous.revenue} />}
          part={share(now.revenue, total.revenue)}
        />
      );
    case "orders":
      return (
        <Metric
          big={big}
          value={formatCount(now.orders)}
          change={<Change now={now.orders} previous={previous.orders} />}
          part={share(now.orders, total.orders)}
        />
      );
    case "average": {
      const avg = averageOrder(now.revenue, now.orders);
      return (
        <Metric
          big={big}
          value={avg === null ? "—" : <Money value={avg} />}
          change={<Change now={avg} previous={averageOrder(previous.revenue, previous.orders)} />}
        />
      );
    }
    case "items": {
      const per = (t: Trio) => (t.orders === 0 ? null : t.items / t.orders);
      const v = per(now);
      return (
        <Metric
          big={big}
          value={v === null ? "—" : oneDecimal(v)}
          change={<Change now={v} previous={per(previous)} />}
        />
      );
    }
    case "ads":
    case "profit":
    case "margin":
      return <Locked />;
    case "channel":
      return null;
  }
}

function ChannelName({ line }: { line: Line }) {
  if (line.to === undefined) return <span>{line.name}</span>;
  return (
    <Link to={line.to} className="font-semibold text-primary-strong hover:underline">
      {line.name}
    </Link>
  );
}

function Rows({
  data,
  canOrders,
  columns: c,
  measure,
}: {
  data: SalesOverview;
  canOrders: boolean;
  columns: Columns<ColumnId>;
  measure: Columns<ColumnId>["measure"];
}) {
  const [open, setOpen] = useState(true);
  const total: Line = { key: "total", name: "Tổng", ...data.total, total: data.total.now };
  const orders: Line = { ...total, key: "orders", name: "Đơn hàng" };
  const lines = [total, orders, ...(open ? channelLines(data, canOrders) : [])];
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
                  col.id === "channel" ? "pl-4" : "text-right last:pr-4",
                  col.className,
                )}
              >
                {LOCKED_COLUMNS.includes(col.id) ? (
                  <span className="inline-flex items-center gap-1">
                    <Lock aria-label="Đang khóa" className="size-3" />
                    {col.label}
                  </span>
                ) : (
                  col.label
                )}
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
                    col.id === "channel" ? "pl-4" : "text-right last:pr-4",
                    col.className,
                  )}
                >
                  {col.id !== "channel" ? (
                    metric(col.id, l, l.key === "total")
                  ) : l.key === "total" ? (
                    <span className="text-base font-semibold">Tổng</span>
                  ) : l.key === "orders" ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="-ml-2 font-semibold"
                      aria-expanded={open}
                      onClick={() => {
                        setOpen(!open);
                      }}
                    >
                      {open ? <ChevronDown /> : <ChevronRight />} Đơn hàng
                    </Button>
                  ) : (
                    <span className="pl-6">
                      <ChannelName line={l} />
                    </span>
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Khối hẹp: thẻ Tổng rồi mỗi kênh một dòng gọn (doanh thu, số đơn), bấm mở thêm. */
function CompactList({
  data,
  canOrders,
  columns: c,
}: {
  data: SalesOverview;
  canOrders: boolean;
  columns: Columns<ColumnId>;
}) {
  const total: Line = { key: "total", name: "Tổng", ...data.total, total: data.total.now };
  const more = (l: Line) => (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 pt-3">
      {COLUMNS.filter((s) => s.id !== "channel" && s.id !== "revenue" && s.id !== "orders" && c.has(s.id)).map((s) => (
        <div key={s.id}>
          <dt className="text-xs text-foreground-mid">{s.label}</dt>
          <dd className="*:ml-0">{metric(s.id, l, false)}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <ul className="divide-y">
      <li className="px-4 py-3">
        <div className="text-base font-semibold">Tổng</div>
        <div className="pt-1">{metric("revenue", total, true)}</div>
        <div className="flex items-baseline gap-2 pt-2">
          <span className="text-xs text-foreground-mid">Số đơn</span>
          <span className="text-sm font-semibold tabular-nums">{formatCount(total.now.orders)}</span>
          <span className="text-xs">
            <Change now={total.now.orders} previous={total.previous.orders} />
          </span>
        </div>
        {more(total)}
      </li>
      {channelLines(data, canOrders).map((l) => (
        <li key={l.key}>
          <Collapsible className="group px-4 py-3">
            <div className="flex items-start gap-3">
              <div className="mr-auto min-w-0 text-sm">
                <ChannelName line={l} />
                <div className="text-xs text-foreground-mid tabular-nums">
                  {formatCount(l.now.orders)} đơn · <Change now={l.now.orders} previous={l.previous.orders} />
                </div>
              </div>
              <div className="text-right">{metric("revenue", l, false)}</div>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`Xem thêm kênh ${l.name}`}>
                  <ChevronDown className="group-data-[state=open]:rotate-180" />
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>{more(l)}</CollapsibleContent>
          </Collapsible>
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

export function ChannelTable({ canStores, canOrders }: { canStores: boolean; canOrders: boolean }) {
  const f = useFilters();
  const columns = useColumns("crm.tong-quan.kenh", COLUMNS);
  const query = { from: f.period.from, to: f.period.to, warehouseIds: f.stores };
  const data = useQuery({
    queryKey: queryKey("reports.overview.sales", query),
    queryFn: () => getSalesOverview(query),
  });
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
        // 830px là bề rộng bảng ở các cột mặc định. Theo bề rộng của khối: tablet còn menu trái cũng không đủ chỗ.
        <div className="@container">
          <div className="@min-[830px]:hidden">
            <CompactList data={data.data} canOrders={canOrders} columns={columns} />
          </div>
          <div className="hidden @min-[830px]:block">
            <Rows data={data.data} canOrders={canOrders} columns={columns} measure={columns.measure} />
          </div>
        </div>
      )}
      <p className="border-t px-4 py-3 text-xs text-muted-foreground">
        Doanh thu và Số đơn tính mọi đơn giao hàng tạo trong kỳ, kể cả đơn đã hủy hoặc hoàn. Mũi tên là % so với kỳ liền
        trước. Mục có khóa sẽ làm sau.
      </p>
    </Section>
  );
}
