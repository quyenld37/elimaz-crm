// Biểu đồ của báo cáo Doanh thu: cột Đơn thành công, đường Lợi nhuận, cũ trước mới sau. Bán lẻ, Bán sỉ có chỗ trong chú
// thích nhưng khóa. Màu chính chỉ cho cột hôm nay (DESIGN.md).
import { Lock } from "lucide-react";
import { cn } from "cn";
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { formatMoney } from "../../../shared/khung";

export interface RevenuePoint {
  /** "25/12/2026" hay "12/2026": khác nhau giữa mọi điểm (kỳ 366 ngày lặp lại ngày/tháng). */
  label: string;
  today: boolean;
  delivered: number;
  profit?: number | undefined;
}

const CONFIG = {
  delivered: { label: "Đơn thành công", color: "var(--color-chart-6)" },
  profit: { label: "Lợi nhuận", color: "var(--color-chart-2)" },
} satisfies ChartConfig;

const SHORT = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

/** Số trên trục tiền: 1.500.000 → "1,5 tr". */
function axisMoney(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return `${SHORT.format(v / 1e9)} tỷ`;
  if (a >= 1e6) return `${SHORT.format(v / 1e6)} tr`;
  if (a >= 1e3) return `${SHORT.format(v / 1e3)} k`;
  return String(v);
}

function Key({ className, children }: { className: string; children: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn("size-2 rounded-full", className)} aria-hidden />
      {children}
    </span>
  );
}

export function RevenueChart({ points, profit }: { points: readonly RevenuePoint[]; profit: boolean }) {
  return (
    <Card className="min-w-0 gap-2 p-4">
      <ChartContainer config={CONFIG} className="aspect-auto h-64 w-full">
        <ComposedChart
          data={points.map((p) => ({ ...p, fill: p.today ? "var(--color-primary)" : "var(--color-delivered)" }))}
          margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="label"
            // Trên trục chỉ ghi ngày/tháng.
            tickFormatter={(v: string) => (v.length === 10 ? v.slice(0, 5) : v)}
            tickLine={false}
            axisLine={false}
            minTickGap={16}
            interval="preserveStartEnd"
          />
          <YAxis width={52} tickLine={false} axisLine={false} tickFormatter={axisMoney} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(value, name) => (
                  <span className="flex flex-1 justify-between gap-4">
                    <span className="text-muted-foreground">{name === "profit" ? "Lợi nhuận" : "Đơn thành công"}</span>
                    <span className="font-semibold tabular-nums">{formatMoney(Number(value))}</span>
                  </span>
                )}
              />
            }
          />
          <Bar dataKey="delivered" fill="var(--color-delivered)" maxBarSize={40} radius={2} isAnimationActive={false} />
          {profit && (
            <Line
              dataKey="profit"
              stroke="var(--color-profit)"
              strokeWidth={points.length > 90 ? 1 : 2}
              // Một điểm thì không có đoạn nào để vẽ: phải có chấm.
              dot={points.length <= 31 ? { r: 3, fill: "var(--color-profit)" } : false}
              isAnimationActive={false}
            />
          )}
        </ComposedChart>
      </ChartContainer>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
        <Key className="bg-chart-6">Đơn thành công</Key>
        {profit && <Key className="bg-chart-2">Lợi nhuận</Key>}
        {["Bán lẻ", "Bán sỉ"].map((t) => (
          <span key={t} className="flex items-center gap-1.5 text-muted-foreground">
            <Lock className="size-3" aria-label="Đang khóa" />
            {t}
          </span>
        ))}
      </div>
    </Card>
  );
}
