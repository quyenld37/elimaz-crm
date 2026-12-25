// Ngăn kéo "Vì sao ra số này" (plan docs/plan/ctv.md việc 4), đọc getAffiliateCommission. Nội dung và thứ tự: explain.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getAffiliateCommission, type CommissionDetail } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Money,
  StatusBadge,
  formatDateTime,
  keepOnToast,
} from "../../shared/khung";
import { LEDGER_TEXT, ledgerAmount } from "./ctvRules";
import { COMMISSION_HUE, COMMISSION_TEXT, explain } from "./commissionRules";
import { OrderLink } from "./ledgerLinks";

export function CommissionDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const phone = useIsMobile();
  const q = useQuery({
    queryKey: queryKey("affiliate", "commission", id),
    queryFn: () => unwrap(getAffiliateCommission({ path: { id } })),
  });
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side={phone ? "bottom" : "right"}
        onInteractOutside={keepOnToast}
        className="gap-0 data-[side=bottom]:max-h-[90dvh] data-[side=bottom]:rounded-t-2xl data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
      >
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="text-base font-semibold">Vì sao ra số này</SheetTitle>
          <SheetDescription className="text-small text-foreground-mid">
            {q.data === undefined
              ? "Hoa hồng của một món trong đơn"
              : `${q.data.commission.affiliateName} · ${q.data.commission.affiliateCode}`}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {q.data !== undefined ? (
            <Body d={q.data} />
          ) : q.error instanceof ApiError && q.error.status === 404 ? (
            <EmptyBlock title="Không tìm thấy dòng hoa hồng" text="Dòng không còn hoặc đường link sai." />
          ) : q.isError ? (
            <ErrorBlock error={q.error} what="dòng hoa hồng này" onRetry={() => void q.refetch()} />
          ) : (
            <div role="status" aria-label="Đang tải">
              <LoadingLines n={8} />
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Body({ d }: { d: CommissionDetail }) {
  const c = d.commission;
  const [now] = useState(() => Date.now());
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1 rounded-xl bg-muted p-3">
        <div className="flex items-center justify-between gap-3">
          <OrderLink id={c.orderId} code={c.orderCode} />
          <StatusBadge hue={COMMISSION_HUE[c.status]}>{COMMISSION_TEXT[c.status]}</StatusBadge>
        </div>
        <div>{c.productName}</div>
        <div className="text-xs text-foreground-mid tabular-nums">
          {c.sku} · SL {c.quantity}
        </div>
      </div>
      <ol className="flex flex-col gap-4">
        {explain(d, now).map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span className="grid size-6 shrink-0 place-items-center rounded-full border text-xs font-semibold tabular-nums">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold">{s.title}</h3>
              {s.facts.length > 0 && (
                <dl className="mt-1 flex flex-col gap-1">
                  {s.facts.map((f) => (
                    <div key={f.label} className="flex items-baseline justify-between gap-4">
                      <dt className="shrink-0 text-foreground-mid">{f.label}</dt>
                      <dd className="min-w-0 text-right break-words">
                        {f.money === undefined ? (
                          f.text
                        ) : (
                          <Money
                            value={f.money}
                            className={cn("font-semibold", f.money < 0 && "text-st-red-fg [&>span]:text-st-red-fg")}
                          />
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {s.note !== undefined && <p className="mt-1 text-xs text-foreground-mid">{s.note}</p>}
            </div>
          </li>
        ))}
      </ol>
      {d.ledger.length > 0 && (
        <div>
          <h3 className="font-semibold">Các lần ghi sổ của món này</h3>
          <ul className="mt-1 divide-y">
            {d.ledger.map((e) => {
              const { value, bucket } = ledgerAmount(e);
              return (
                <li key={e.id} className="flex items-baseline justify-between gap-3 py-2">
                  <span>
                    {LEDGER_TEXT[e.kind]}
                    <span className="block text-xs text-foreground-mid tabular-nums">
                      {formatDateTime(e.createdAt)}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className={cn("font-semibold tabular-nums", value < 0 && "text-st-red-fg")}>
                      {value > 0 && "+"}
                      <Money value={value} className={cn(value < 0 && "[&>span]:text-st-red-fg")} />
                    </span>
                    <span className="block text-xs text-foreground-mid">{bucket}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
