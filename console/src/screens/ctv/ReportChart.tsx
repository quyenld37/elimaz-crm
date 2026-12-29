// Biểu đồ của Báo cáo CTV: cột số đơn ghi nhận theo ngày. Màu chính chỉ cho cột hôm nay (DESIGN.md).
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { dayText, formatCount } from "../../shared/khung";

const CONFIG = { orders: { label: "Đơn", color: "var(--color-chart-6)" } } satisfies ChartConfig;

function Line({ label, value }: { label: string; value: number }) {
  return (
    <span className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold tabular-nums">{formatCount(value)}</span>
    </span>
  );
}

export function ReportChart({
  days,
  today,
}: {
  days: readonly { day: string; orders: number; clicks: number }[];
  today: string;
}) {
  return (
    <Card className="min-w-0 gap-3 p-4">
      <h2 className="text-base font-semibold">Số đơn theo ngày</h2>
      <ChartContainer config={CONFIG} className="aspect-auto h-52 w-full">
        <BarChart
          data={days.map((d) => ({
            ...d,
            label: dayText(d.day),
            fill: d.day === today ? "var(--color-primary)" : "var(--color-orders)",
          }))}
          margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="label"
            // Trên trục chỉ ghi ngày/tháng.
            tickFormatter={(v: string) => v.slice(0, 5)}
            tickLine={false}
            axisLine={false}
            minTickGap={16}
          />
          <YAxis width={32} tickLine={false} axisLine={false} allowDecimals={false} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(value, _name, _item, _index, payload) => (
                  <span className="flex flex-1 flex-col gap-1">
                    <Line label="Đơn" value={Number(value)} />
                    <Line label="Lượt bấm" value={"clicks" in payload ? Number(payload.clicks) : 0} />
                  </span>
                )}
              />
            }
          />
          <Bar dataKey="orders" fill="var(--color-orders)" maxBarSize={40} radius={2} isAnimationActive={false} />
        </BarChart>
      </ChartContainer>
    </Card>
  );
}
