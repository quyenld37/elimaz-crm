// Popup "Xem hành trình đơn" (plan việc 10): nhận hàng ở đâu, mua gì, bao nhiêu tiền, hãng đã chở tới đâu. Chỉ xem.
import { addressText } from "../../shared/address";
import { useQuery } from "@tanstack/react-query";
import { Lock, MapPin, Route } from "lucide-react";
import { listShipmentEvents, type Order, type ShipmentEvent } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  ErrorBlock,
  LoadingLines,
  Money,
  Popup,
  PopupBody,
  PopupFooter,
  Thumb,
  formatCount,
  formatDateTime,
  maskPhone,
  thumbSrc,
} from "../../shared/khung";
import { carrierName } from "../shipping/quoteRules";
import { SHIPMENT_TOPIC, useCurrentShipment } from "../shipping/useShipment";
import { Steps } from "./Steps";
import { journeySteps } from "./timelineRules";

/** Mọi chặng của một vận đơn: còn nextCursor thì đọc tiếp cho hết. */
async function allEvents(id: string): Promise<ShipmentEvent[]> {
  const all: ShipmentEvent[] = [];
  let cursor: string | undefined;
  do {
    const page = await unwrap(
      listShipmentEvents({ path: { id }, query: { limit: 100, ...(cursor === undefined ? {} : { cursor }) } }),
    );
    all.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return all;
}

export function Journey({ o, shipmentId, onClose }: { o: Order; shipmentId: string; onClose: () => void }) {
  const shipment = useCurrentShipment(shipmentId).data;
  const events = useQuery({
    queryKey: queryKey(SHIPMENT_TOPIC, "events", shipmentId),
    queryFn: () => allEvents(shipmentId),
  });
  const a = o.shipAddress;
  const discount = o.discountTotal ?? 0;
  const steps = journeySteps(events.data ?? [], shipment);
  const sums = [
    { k: "Tổng tiền hàng", v: o.subtotal },
    { k: "Chiết khấu", v: -discount },
    { k: "Phí vận chuyển", v: o.shippingFee },
  ];
  return (
    <Popup
      icon={Route}
      size="lg"
      title={`Hành trình đơn ${o.code}`}
      text="Hãng vận chuyển đã chở tới đâu"
      onClose={onClose}
    >
      <PopupBody>
        <section className="flex gap-3">
          <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0">
            <div className="font-semibold">Địa chỉ nhận hàng</div>
            <div>
              {a?.name}
              {a?.phone !== undefined && (
                <span className="text-foreground-mid tabular-nums"> · {maskPhone(a.phone)}</span>
              )}
            </div>
            <div className="text-foreground-mid">{addressText(a)}</div>
          </div>
        </section>
        <Separator />
        <section className="flex flex-col gap-3">
          {o.items.map((it) => (
            <div key={it.id} className="flex items-center gap-3">
              <Thumb src={thumbSrc(it.thumbnail)} />
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 font-medium">{it.name}</div>
                <div className="text-xs text-foreground-mid">
                  <Money value={it.unitPrice} /> × {formatCount(it.qty)}
                  {(it.lineDiscount ?? 0) > 0 && (
                    <span className="text-st-orange-fg">
                      {" "}
                      · giảm <Money value={it.lineDiscount ?? 0} />
                    </span>
                  )}
                </div>
              </div>
              <Money value={it.unitPrice * it.qty - (it.lineDiscount ?? 0)} className="font-semibold" />
            </div>
          ))}
          <dl className="flex flex-col gap-1.5 rounded-lg bg-muted px-3 py-2.5">
            {sums.map(({ k, v }) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-foreground-mid">{k}</dt>
                <dd>
                  <Money value={v} />
                </dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 font-semibold">
              <dt>Tổng thanh toán</dt>
              <dd>
                <Money value={o.grandTotal} />
              </dd>
            </div>
          </dl>
        </section>
        <Separator />
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold">Vận chuyển</span>
            {shipment !== undefined && (
              <span>{carrierName(shipment.carrierKey, shipment.accountName ?? shipment.carrierKey)}</span>
            )}
            <span className="break-all text-foreground-mid tabular-nums">{shipment?.trackingCode ?? "Chưa có mã"}</span>
            <Button variant="ghost" size="sm" disabled className="ml-auto">
              <Lock /> Sao chép liên kết
            </Button>
          </div>
          {events.isPending ? (
            <LoadingLines />
          ) : events.isError ? (
            <ErrorBlock error={events.error} what="hành trình" onRetry={() => void events.refetch()} />
          ) : steps.length === 0 ? (
            <p className="text-muted-foreground">Hãng chưa cập nhật hành trình</p>
          ) : (
            <Steps items={steps.map((s) => ({ key: s.key, title: s.text, meta: formatDateTime(s.at) }))} />
          )}
        </section>
      </PopupBody>
      <PopupFooter cancel="Đóng" onCancel={onClose} />
    </Popup>
  );
}
