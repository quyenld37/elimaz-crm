// Đơn mới (plan việc 3): vài đơn mới nhất, bấm mở chi tiết ngay trên Tổng quan. Nhãn và chi tiết là của màn Đơn hàng.
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { Globe, MessageCircle, UserRound } from "lucide-react";
import { listOrders, listTrafficSources, type OrderChannel } from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { useNow } from "../../../app/useNow";
import { Button } from "@/components/ui/button";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Money,
  Section,
  listTime,
  orderSlots,
  vnMidnight,
} from "../../../shared/khung";

/** Đủ cao bằng khối Đơn hàng và biểu đồ, không dài thành một danh sách thứ hai. */
const LIMIT = 7;

const CHANNEL_ICON: Partial<Readonly<Record<OrderChannel, typeof Globe>>> = {
  facebook: MessageCircle,
  zalo: MessageCircle,
  web: Globe,
};

export function LatestOrders() {
  const [sp] = useSearchParams();
  const today = vnMidnight(useNow(), 0);
  const slots = orderSlots();
  const list = useQuery({
    queryKey: queryKey("order.changed", "list", { limit: LIMIT }),
    queryFn: () => unwrap(listOrders({ query: { limit: LIMIT } })),
  });
  // Tên nguồn: cùng khóa truy vấn với màn Đơn; chưa tải được thì chỉ còn biểu tượng và giờ.
  const sources = useQuery({
    queryKey: queryKey("order.sources"),
    queryFn: () => unwrap(listTrafficSources()),
  });
  const rows = list.data?.items ?? [];
  const linkTo = (id: string) => {
    const next = new URLSearchParams(sp);
    next.set("don", id);
    next.delete("tab");
    return `?${next.toString()}`;
  };
  return (
    <Section title="Đơn mới" className="px-0 py-0">
      {list.data === undefined && list.isError ? (
        <ErrorBlock error={list.error} what="đơn mới" onRetry={() => void list.refetch()} />
      ) : list.data === undefined ? (
        <div className="p-4">
          <LoadingLines n={6} />
        </div>
      ) : rows.length === 0 ? (
        <EmptyBlock title="Chưa có đơn nào" />
      ) : (
        <ul className="divide-y">
          {rows.map((o) => {
            const source = sources.data?.items.find((s) => s.id === o.trafficSourceId)?.name ?? "";
            // Đơn khách trả là một đơn riêng (ADR-52): số tiền như cột Tiền thu của màn Đơn hàng, không như một đơn bán.
            const isReturn = o.kind === "customer_return";
            const Icon = CHANNEL_ICON[o.channel ?? "manual"] ?? UserRound;
            return (
              <li key={o.id}>
                <Link to={linkTo(o.id)} replace className="flex gap-3 px-4 py-3 hover:bg-muted">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-foreground-mid">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    {/* Tên và tiền luôn chung một dòng để mọi đơn cao bằng nhau; tên dài thì cắt, rê chuột xem đủ. */}
                    <span className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={o.customerName}>
                        {o.customerName}
                      </span>
                      <Money
                        value={isReturn ? (o.collectAmount ?? 0) : o.grandTotal}
                        className="shrink-0 text-sm font-semibold"
                      />
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-xs text-foreground-mid tabular-nums">
                        {[isReturn ? "Khách trả" : "", listTime(o.createdAt, today), source]
                          .filter((x) => x !== "")
                          .join(" · ")}
                      </span>
                      {slots !== undefined && <slots.Badge o={o} />}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <div className="border-t px-4 py-2">
        <Button asChild variant="link" className="h-auto p-0 py-1 text-primary-strong">
          <Link to="/don">Xem tất cả đơn</Link>
        </Button>
      </div>
      {slots !== undefined && <slots.Peek ids={rows.map((o) => o.id)} />}
    </Section>
  );
}
