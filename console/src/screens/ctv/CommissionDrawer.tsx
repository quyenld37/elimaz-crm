// Ngăn kéo "Vì sao ra số này" (plan docs/plan/ctv.md việc 4), đọc getAffiliateCommission; bỏ CTV khỏi đơn (việc 12). Nội dung và thứ tự: explain.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getAffiliateCommission, setAffiliateOrderAttribution, type CommissionDetail } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Money,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  StatusBadge,
  formatDateTime,
  keepOnToast,
  usePerms,
} from "../../shared/khung";
import { Note, useAct } from "./AffiliateActions";
import { ledgerAmount, ledgerText } from "./ctvRules";
import { COMMISSION_HUE, COMMISSION_TEXT, explain } from "./commissionRules";
import { OrderLink } from "./ledgerLinks";
import { longReasonError } from "./requestRules";

export function CommissionDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const phone = useIsMobile();
  const { can } = usePerms();
  const [dropping, setDropping] = useState(false);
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
            <Body
              d={q.data}
              onDrop={
                canDrop(q.data, can("affiliate.attribution.manage"))
                  ? () => {
                      setDropping(true);
                    }
                  : undefined
              }
            />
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
      {dropping && q.data !== undefined && (
        <DropPopup
          d={q.data}
          onClose={() => {
            setDropping(false);
          }}
        />
      )}
    </Sheet>
  );
}

/** Còn hoa hồng để bỏ: đơn chưa bị loại và dòng chưa hủy. */
const canDrop = (d: CommissionDetail, manage: boolean) =>
  manage && d.attribution.reviewStatus !== "rejected" && d.commission.status !== "cancelled";

function Body({ d, onDrop }: { d: CommissionDetail; onDrop: (() => void) | undefined }) {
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
                    {ledgerText(e)}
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
      {onDrop !== undefined && (
        <Button variant="outline" className="h-10 self-start text-st-red-fg max-md:h-11 max-md:w-full" onClick={onDrop}>
          <Ban /> Bỏ CTV khỏi đơn
        </Button>
      )}
    </div>
  );
}

function DropPopup({ d, onClose }: { d: CommissionDetail; onClose: () => void }) {
  const a = d.attribution;
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const act = useAct(
    (key, note: string) =>
      unwrap(
        setAffiliateOrderAttribution({
          path: { orderId: a.orderId },
          body: { version: a.version, reason: note },
          headers: { "Idempotency-Key": key },
        }),
      ),
    `Đã bỏ CTV khỏi đơn ${a.orderCode}`,
    "Chưa bỏ được CTV khỏi đơn",
    onClose,
  );
  const error = longReasonError(reason);
  const gone = a.reviewStatus === "rejected";
  const late = d.commission.status === "approved" || d.commission.status === "paid";
  return (
    <Popup
      icon={Ban}
      tone="danger"
      title="Bỏ CTV khỏi đơn"
      text="Hoa hồng của cả đơn về 0đ. Đơn của khách không đổi."
      busy={act.busy}
      dirty={reason !== ""}
      onClose={onClose}
    >
      <PopupBody className="gap-3">
        <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
          <div className="min-w-0">
            <div className="font-semibold tabular-nums">{a.orderCode}</div>
            <div className="text-xs text-foreground-mid">
              {a.affiliateName} · {a.affiliateCode}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-xs text-foreground-mid">Hoa hồng của đơn</div>
            <Money value={a.commission} className="font-semibold" />
          </div>
        </div>
        {late && <p className="text-st-amber-fg">Khoản đã duyệt hoặc đã trả sẽ trừ vào số dư của CTV.</p>}
        <Note
          id="ctv-ly-do-bo"
          label="Lý do *"
          placeholder="VD: Khách báo tự tìm tới shop, không qua CTV"
          help="Ít nhất 10 chữ."
          max={500}
          disabled={act.busy}
          value={reason}
          error={tried ? error : undefined}
          onChange={setReason}
        />
        {gone && <PopupError>Người khác đã bỏ CTV khỏi đơn này.</PopupError>}
        {!gone && act.message !== null && (
          <PopupError>
            {act.code === "attribution_locked" ? "Đơn đã giao nên bạn chưa đủ quyền. Nhờ Chủ shop bỏ." : act.message}
          </PopupError>
        )}
      </PopupBody>
      <PopupFooter
        confirm="Bỏ CTV"
        icon={Ban}
        danger
        busy={act.busy}
        onCancel={onClose}
        onConfirm={() => {
          setTried(true);
          if (!gone && error === undefined) void act.run(reason.trim());
        }}
      />
    </Popup>
  );
}
