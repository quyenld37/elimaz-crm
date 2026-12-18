// Thử phần nhìn màn Tổng quan trên khung mới (Task 716, lô 1 mục 5: kiểm khung với ô số, biểu đồ, danh sách việc).
// Chỉ phần nhìn, dữ liệu giả; chữ giữ như màn thật src/screens/reports/Dashboard.tsx. Biểu đồ: `chart` của shadcn
// (recharts). tt=thuong|rong|loi|tai.
import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, ChevronRight } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "cn";
import { EmptyBlock, ErrorBlock, Money, Num, OneLine, PageHeader, formatMoney } from "../shared/khung";
import { NAME_120, NOSPACE_60 } from "./data";

const DAYS = Array.from({ length: 14 }, (_, i) => ({
  ngay: `${String(5 + i).padStart(2, "0")}/12`,
  doanhSo: [12.4, 18.9, 9.2, 22.5, 31.8, 14.1, 0, 26.3, 19.7, 41.2, 28.4, 17.6, 35.9, 24.8][i] ?? 0,
}));
const DAY_CONFIG = { doanhSo: { label: "Doanh số (triệu ₫)", color: "var(--chart-1)" } } satisfies ChartConfig;

const CHANNELS = [
  { kenh: "Website", phan: 38, tien: 186_400_000 },
  { kenh: "Facebook", phan: 27, tien: 132_450_000 },
  { kenh: "Zalo", phan: 18, tien: 88_300_000 },
  { kenh: "TikTok Shop", phan: 12, tien: 58_870_000 },
  { kenh: "Tại cửa hàng", phan: 5, tien: 24_530_000 },
];

const TODO = [
  { label: "Chờ duyệt giảm giá", n: 3, hot: true },
  { label: "Chờ hàng", n: 12, hot: true },
  { label: "Thất bại", n: 4, hot: true },
  { label: "Chờ khách xác nhận", n: 37, hot: false },
  { label: "Chưa gửi hãng", n: 99_999, hot: false },
  { label: "Đang yêu cầu hủy", n: 0, hot: false },
];

function Kpi({ label, value, delta, note }: { label: string; value: ReactNode; delta?: number; note?: string }) {
  const up = delta !== undefined && delta >= 0;
  return (
    <Card className="min-w-0 gap-2 py-4">
      <CardHeader className="px-4">
        <CardDescription className="truncate" title={label}>
          {label}
        </CardDescription>
        <CardTitle className="text-lg font-semibold whitespace-nowrap tabular-nums sm:text-2xl">{value}</CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-wrap items-center gap-x-1.5 px-4 text-xs text-muted-foreground">
        {delta !== undefined && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 font-medium tabular-nums",
              up ? "text-st-green-fg" : "text-st-red-fg",
            )}
          >
            {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
            {Math.abs(delta).toLocaleString("vi-VN")}%
          </span>
        )}
        <span className="min-w-0">{note ?? "so cùng giờ hôm qua"}</span>
      </CardContent>
    </Card>
  );
}

export function TongQuan({ tt }: { tt: string }) {
  const empty = tt === "rong";
  const period = (
    <ToggleGroup type="single" defaultValue="hom-nay" variant="outline" size="sm" aria-label="Kỳ">
      <ToggleGroupItem value="hom-nay">Hôm nay</ToggleGroupItem>
      <ToggleGroupItem value="hom-qua">Hôm qua</ToggleGroupItem>
      <ToggleGroupItem value="7">7 ngày</ToggleGroupItem>
      <ToggleGroupItem value="30">30 ngày</ToggleGroupItem>
    </ToggleGroup>
  );
  if (tt === "loi") {
    return (
      <div className="flex flex-col gap-4 p-3 md:p-5">
        <PageHeader title="Tổng quan" actions={period} />
        <ErrorBlock what="báo cáo" requestId="7f3a-91c2" onRetry={() => undefined} />
      </div>
    );
  }
  const loading = tt === "tai";
  return (
    <div className="flex min-w-0 flex-col gap-4 p-3 md:p-5">
      <PageHeader title="Tổng quan" aside="Số chính của kỳ" actions={period} />
      <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        {loading ? (
          Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-28" />)
        ) : (
          <>
            <Kpi
              label="Doanh số hôm nay"
              value={<Money value={empty ? 0 : 1_234_567_890} />}
              delta={empty ? undefined : 12.4}
            />
            <Kpi label="Đơn lên" value={<Num value={empty ? 0 : 99_999} />} delta={empty ? undefined : -3.2} />
            <Kpi label="Giá trị TB" value={<Money value={empty ? 0 : 489_000} />} delta={empty ? undefined : 0} />
            <Kpi label="Tỷ lệ hoàn 30 ngày" value={empty ? "0%" : "4,7%"} delta={empty ? undefined : -0.8} />
            <Kpi label="Lợi nhuận gộp" value="—" note="Chưa có giá vốn · nhập ở Sản phẩm" />
          </>
        )}
      </div>
      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4">
          <CardTitle className="text-sm">Mục tiêu doanh số ngày</CardTitle>
          <CardDescription>
            {empty ? "0" : "68"}% · <Money value={empty ? 0 : 34_000_000} /> / <Money value={50_000_000} />
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4">
          <Progress value={empty ? 0 : 68} aria-label="Mục tiêu doanh số ngày" />
        </CardContent>
      </Card>
      <div className="grid min-w-0 gap-4 xl:grid-cols-3">
        <Card className="min-w-0 gap-3 py-4 xl:col-span-2">
          <CardHeader className="px-4">
            <CardTitle className="text-sm">Theo ngày</CardTitle>
            <CardDescription>Doanh số thành công · Đơn nháp chưa chốt không tính.</CardDescription>
          </CardHeader>
          <CardContent className="px-2 md:px-4">
            {loading ? (
              <Skeleton className="h-64 w-full" />
            ) : empty ? (
              <EmptyBlock title="Chưa có đơn nào lên trong kỳ này" text="Chọn kỳ khác để xem số cũ." />
            ) : (
              <ChartContainer config={DAY_CONFIG} className="aspect-auto h-64 w-full">
                <BarChart data={DAYS} margin={{ left: 0, right: 8 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="ngay" tickLine={false} axisLine={false} tickMargin={8} minTickGap={8} />
                  <YAxis tickLine={false} axisLine={false} width={32} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="doanhSo" fill="var(--color-doanhSo)" radius={4} isAnimationActive={false} />
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>
        <Card className="min-w-0 gap-3 py-4">
          <CardHeader className="px-4">
            <CardTitle className="text-sm">Việc cần làm ngay</CardTitle>
            <CardDescription>Việc cần làm ngay của bạn.</CardDescription>
          </CardHeader>
          <CardContent className="px-2">
            {loading ? (
              <Skeleton className="h-56 w-full" />
            ) : (
              <ul className="flex flex-col">
                {TODO.map((t) => (
                  <li key={t.label}>
                    <a
                      href="#"
                      className="flex h-row min-w-0 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted"
                    >
                      <span className={cn("size-2 shrink-0 rounded-full", t.hot ? "bg-st-red-fg" : "bg-st-amber-fg")} />
                      <OneLine text={t.label} className="flex-1" />
                      <Num value={empty ? 0 : t.n} className="font-medium" />
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-3">
        <Card className="min-w-0 gap-3 py-4 xl:col-span-2">
          <CardHeader className="px-4">
            <CardTitle className="text-sm">Tỷ lệ doanh số theo kênh</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 px-4">
            {(loading ? [] : CHANNELS).map((c) => (
              <div key={c.kenh} className="grid min-w-0 grid-cols-[7rem_1fr_auto] items-center gap-3 text-sm">
                <OneLine text={c.kenh} />
                <Progress value={empty ? 0 : c.phan} aria-label={c.kenh} />
                <span className="text-right whitespace-nowrap tabular-nums">
                  {empty ? 0 : c.phan}% · {formatMoney(empty ? 0 : c.tien)}
                </span>
              </div>
            ))}
            {loading && <Skeleton className="h-40 w-full" />}
          </CardContent>
        </Card>
        <Card className="min-w-0 gap-3 py-4">
          <CardHeader className="px-4">
            <CardTitle className="text-sm">Khách đáng chú ý</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 px-2">
            {empty ? (
              <EmptyBlock
                title="Chưa có khách cần chú ý"
                text="Sinh nhật hôm nay và khách lâu không mua sẽ hiện ở đây."
              />
            ) : (
              [
                { name: NAME_120, why: "Sinh nhật hôm nay" },
                { name: NOSPACE_60, why: "92 ngày lâu không mua" },
                { name: "Phạm Thu Hà 🌷", why: "Sinh nhật cần nhắn" },
              ].map((k) => (
                <div key={k.name} className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <OneLine text={k.name} className="text-sm font-medium" />
                    <span className="text-xs text-muted-foreground">{k.why}</span>
                  </div>
                  <Button size="sm" variant="outline">
                    Nhắn
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
