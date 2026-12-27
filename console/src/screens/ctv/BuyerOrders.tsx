// Các đơn cùng người nhận của một đơn máy giữ (plan docs/plan/ctv.md việc 11): đã mua bao nhiêu qua CTV này, mốc bao
// nhiêu, đơn nào cùng SĐT hay cùng địa chỉ. Chỉ tải khi mở ra xem.
import { useQuery } from "@tanstack/react-query";
import { getAffiliateAttributionBuyer } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { ErrorBlock, LoadingLines, Money, formatCount, formatDate, formatMoney } from "../../shared/khung";
import { OrderLink } from "./ledgerLinks";
import { sameText } from "./requestRules";

const REVIEW = { ok: "Được tính", held: "Đang giữ", rejected: "Không tính" } as const;

export function BuyerOrders({ id }: { id: string }) {
  const q = useQuery({
    queryKey: queryKey("affiliate", "attributions", "buyer", id),
    queryFn: () => unwrap(getAffiliateAttributionBuyer({ path: { id } })),
  });
  if (q.data === undefined)
    return q.isError ? (
      <ErrorBlock error={q.error} what="các đơn cùng người nhận" onRetry={() => void q.refetch()} />
    ) : (
      <div role="status" aria-label="Đang tải">
        <LoadingLines n={3} />
      </div>
    );
  const b = q.data;
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <p>
        Người nhận này đã mua <Money value={b.total} className="font-semibold" /> qua CTV này trong{" "}
        {formatCount(b.holdDays)} ngày. Mốc giữ là {formatMoney(b.holdAmount)}.
      </p>
      <ul className="-mx-3 max-h-80 divide-y overflow-y-auto border-y">
        {b.orders.map((o) => (
          <li
            key={o.orderId}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5 px-3 py-2 @3xl:grid-cols-[14rem_minmax(0,1fr)_6rem_8rem]"
          >
            <span className="flex flex-wrap items-baseline gap-x-2">
              <OrderLink id={o.orderId} code={o.orderCode} />
              <span className="text-xs text-foreground-mid tabular-nums">{formatDate(o.createdAt)}</span>
            </span>
            <Money value={o.amount} className="text-right font-semibold @3xl:order-last" />
            <span className="text-foreground-mid">{o.isCurrent ? "Đơn đang xem" : sameText(o)}</span>
            <span className="text-right text-foreground-mid @3xl:text-left">{REVIEW[o.reviewStatus]}</span>
          </li>
        ))}
      </ul>
      {b.orderCount > b.orders.length && (
        <p className="text-foreground-mid">
          Hiện {formatCount(b.orders.length)} đơn mới nhất trong {formatCount(b.orderCount)} đơn.
        </p>
      )}
      <p className="text-foreground-mid">Còn nghi thì mở đơn, gọi người mua theo SĐT trên đơn.</p>
    </div>
  );
}
