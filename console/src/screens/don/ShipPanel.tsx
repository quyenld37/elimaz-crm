// Tab Gửi vận chuyển của chi tiết đơn (plan việc 5), bày như Nhanh: trái là Đơn hàng (tiền, phí ship báo khách sửa được),
// phải là Bảng giá vận chuyển (tùy chọn giao, khối lượng, chọn hãng) và nút gửi. Gửi hỏi lại đúng một lần. Không chắc hãng đã nhận thì dừng ở "chưa rõ", không cho gửi lần hai.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { Printer, ShieldCheck, Truck, Weight, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { createShipment, type CreateShipmentRequest, type Order } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import {
  LockedMenu,
  Money,
  PERM,
  Popup,
  PopupBody,
  PopupFooter,
  Section,
  displayPhone,
  formatCount,
  formatMoney,
  isConflict,
  moneyInput,
  parseMoney,
} from "../../shared/khung";
import { CustomerBar } from "../../shared/CustomerBar";
import { areaText } from "./listRules";
import { TEXT_CONFLICT, failToast, sendAct } from "./orderActions";
import { ORDER_TOPIC, reloadOrder } from "./orderData";
import { OrderShipment } from "./OrderShipment";
import { editedParcel, keepParcel, parcelForm, parcelOf, withRefuseFee, type ParcelDraft } from "./parcelDraft";
import { useRefuseFee } from "../../shared/refuseFee";
import { ParcelFields, ShipFeeField } from "./ParcelFields";
import { QuoteTable, useQuoteBoard } from "./QuoteList";
import { orderPoints } from "./redeemRules";
import { carrierName } from "../shipping/quoteRules";
import { sendOutcome, type SendResult } from "./useShipSend";
import { useOrderCustomer } from "./useOrderCustomer";

export function ShipPanel({ o, can, onPrint }: { o: Order; can: (p: string) => boolean; onPrint: () => void }) {
  if (o.currentShipmentId !== undefined) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <OrderShipment o={o} can={can} />
        {can(PERM.shipmentPrint) && (
          <Button size="lg" className="h-10 self-end max-md:h-11 max-md:w-full" onClick={onPrint}>
            <Printer /> In đơn
          </Button>
        )}
      </div>
    );
  }
  return <Send o={o} can={can} />;
}

function Send({ o, can }: { o: Order; can: (p: string) => boolean }) {
  const qc = useQueryClient();
  const [rawParcel, setParcel] = useState(() => parcelOf(o));
  const common = useRefuseFee();
  // Phí khi từ chối chưa rõ (đơn chưa tự đặt, cài đặt chưa đọc được): chưa hỏi giá, chưa gửi.
  const feeKnown = rawParcel.feeOnRefuse !== null || common.fee !== undefined;
  const parcel = withRefuseFee(rawParcel, common.fee ?? 0);
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const change = (next: ParcelDraft) => {
    const d = editedParcel(rawParcel, parcel, next);
    setParcel(d);
    keepParcel(o, d);
  };
  const canQuote = can(PERM.shipmentQuote);
  const board = useQuoteBoard(
    o,
    parcel,
    (pick) => {
      change({ ...parcel, pick });
    },
    canQuote && feeKnown,
  );
  const customer = useOrderCustomer(o.customerId);
  const ship = useWriteAction((key, b: { id: string; body: CreateShipmentRequest }) =>
    unwrap(createShipment({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );
  const { ready } = board;
  // Tên hãng của dòng giá đang chọn; chưa có giá thì gọi chung là hãng.
  const carrier = ready === null ? "hãng vận chuyển" : carrierName(ready.quote.carrierKey, ready.quote.accountName);
  const fee = ready?.quote.feeTotal;

  // Phí ship báo khách: rời ô là lưu vào đơn, vì số tiền shipper thu tính từ đơn. null: đang đúng như đơn.
  const [typed, setTyped] = useState<string | null>(null);
  const [follow, setFollow] = useState(false);
  const act = useWriteAction(sendAct);
  const typedFee = typed === null ? o.shippingFee : parseMoney(typed);
  const saveFee = async (shippingFee: number | null) => {
    if (shippingFee === null || act.pending) return;
    if (shippingFee !== o.shippingFee) {
      const r = await act.run({ kind: "update", id: o.id, req: { version: o.version ?? 0, shippingFee } });
      if (!r.ok) {
        setFollow(false);
        failToast("Chưa lưu được phí ship", r.error);
        if (isConflict(r.error)) reloadOrder(qc, o.id);
        return;
      }
      await qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
      toast.success("Đã lưu phí ship báo khách");
    }
    setTyped(null);
  };
  // Đang tích "Lấy theo phí HVC": phí hãng đổi (đổi dịch vụ, khối lượng) thì phí báo khách đổi theo.
  const followFee = useEffectEvent((n: number) => void saveFee(n));
  useEffect(() => {
    if (!follow || fee === undefined || fee === o.shippingFee) return undefined;
    const t = setTimeout(() => {
      followFee(fee);
    }, 0);
    return () => {
      clearTimeout(t);
    };
  }, [follow, fee, o.shippingFee]);
  const feePending = typed !== null || act.pending || (follow && fee !== o.shippingFee);
  // Chưa rõ hãng đã nhận hay chưa: khóa nút gửi, tránh hai vận đơn cho một đơn.
  const unsure = result?.state === "unsure";

  // Đơn chưa xác nhận: xác nhận trước rồi gửi luôn, như Nhanh.
  const waiting = o.status !== "confirmed";
  const send = async () => {
    if (ready === null) return;
    if (waiting) {
      const c = await act.run({ kind: "confirm", id: o.id, version: o.version ?? 0 });
      if (!c.ok) {
        failToast(`Chưa xác nhận được đơn ${o.code}, chưa gửi SPX`, c.error);
        reloadOrder(qc, o.id);
        return;
      }
    }
    const { quote, params, size } = ready;
    const r = await ship.run({
      id: o.id,
      body: {
        carrierAccountId: quote.carrierAccountId,
        ...(quote.quoteId === undefined ? {} : { quoteId: quote.quoteId }),
        ...(quote.service === undefined ? {} : { service: quote.service }),
        ...params,
        ...size,
      },
    });
    const out = sendOutcome(r);
    if (!r.ok && r.error instanceof ApiError && r.error.code === "quote_stale") {
      setResult({ state: "failed", reason: "Giá vừa đổi. Đã hỏi phí mới, xem lại rồi gửi." });
      toast.warning("Giá vừa đổi, chưa gửi", { description: "Đã hỏi phí mới. Xem lại rồi gửi." });
      void board.recalc();
    } else {
      setResult(out);
      if (out.state === "sent") {
        toast.success(`Đã chuyển đơn ${o.code} sang ${carrier}`, {
          description: "Hãng không nhận thì đơn báo đỏ kèm lý do.",
        });
      } else if (out.state === "failed") failToast(`Chưa gửi được đơn ${o.code}`, out.reason);
      else toast.warning(`Chưa rõ ${carrier} đã nhận đơn ${o.code}`, { description: out.reason, duration: 15_000 });
    }
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
  };

  // discountTotal gồm cả tiền giảm do tiêu điểm: tách ra, ghi như tab Thông tin.
  const points = orderPoints(o);
  // discountTotal cũng gồm tiền của mã giảm giá: tách ra như tab Thông tin.
  const coupon = o.couponDiscount ?? 0;
  const discount = (o.discountTotal ?? 0) - points.discount - coupon;
  const prepaid = o.prepaidTotal ?? 0;
  const tile = (Icon: LucideIcon, k: string, v: ReactNode) => (
    <div className="rounded-lg bg-muted px-3 py-2">
      <dt className="flex items-center gap-1.5 text-xs text-foreground-mid">
        <Icon className="size-3.5" aria-hidden /> {k}
      </dt>
      <dd className="mt-0.5 font-semibold tabular-nums">{v}</dd>
    </div>
  );
  const row = (k: ReactNode, v: ReactNode) => (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-foreground-mid">{k}</dt>
      <dd className="text-right tabular-nums">{v}</dd>
    </div>
  );
  const problem = result !== null && result.state !== "sent" ? result.reason : null;
  const locked = ship.pending || unsure;
  return (
    <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      <Section
        title="Đơn hàng"
        className="flex flex-col gap-4"
        aside={
          <span className="text-small text-foreground-mid tabular-nums">
            {formatCount(o.items.reduce((n, i) => n + i.qty, 0))} sản phẩm
          </span>
        }
      >
        {customer.data !== undefined && <CustomerBar stats={customer.data.stats} />}
        <div className="overflow-hidden rounded-lg border">
          <div className="flex flex-col gap-2.5 p-3">
            <dl className="flex flex-col gap-2.5">
              {row("Tiền hàng", <Money value={o.subtotal} />)}
              {discount > 0 &&
                row("Chiết khấu", <Money value={-discount} className="text-st-orange-fg [&>span]:text-st-orange-fg" />)}
              {coupon > 0 &&
                row(
                  `Mã giảm giá ${o.couponCode ?? ""}`,
                  <Money value={-coupon} className="text-st-orange-fg [&>span]:text-st-orange-fg" />,
                )}
              {points.discount > 0 &&
                row(
                  `Tiêu ${formatCount(points.redeemed)} điểm`,
                  <Money value={-points.discount} className="text-st-orange-fg [&>span]:text-st-orange-fg" />,
                )}
              {prepaid > 0 && row("Đã trả trước", <Money value={-prepaid} />)}
            </dl>
            {!can(PERM.orderUpdate) ? (
              <dl>{row("Phí ship báo khách", <Money value={o.shippingFee} />)}</dl>
            ) : (
              <ShipFeeField
                id="gui-phi-ship"
                inline
                value={typed ?? moneyInput(o.shippingFee)}
                error={
                  typedFee === null
                    ? "Phí ship phải là số tiền, ví dụ 30.000."
                    : act.error !== null
                      ? isConflict(act.error)
                        ? TEXT_CONFLICT
                        : errorMessage(act.error)
                      : null
                }
                disabled={locked || act.pending || o.editScope?.shipping !== true}
                follow={follow}
                followHint={follow || fee !== undefined || board.loading ? null : "Tích được khi đã có phí SPX."}
                onChange={setTyped}
                onDone={() => {
                  if (typed !== null) void saveFee(typedFee);
                }}
                onFollow={(on) => {
                  setTyped(null);
                  setFollow(on);
                }}
                noFollow={!canQuote}
              />
            )}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-st-green-line bg-st-green-bg px-3 py-2.5 text-st-green-fg">
            <span className="font-semibold">Thu người nhận</span>
            <span className="flex h-8 items-center">
              {feePending ? (
                <Spinner />
              ) : (
                <Money value={o.codAmount} className="text-2xl font-bold tracking-tight [&>span]:text-st-green-fg" />
              )}
            </span>
          </div>
        </div>
        <dl className="flex flex-col gap-2.5 rounded-lg border p-3">
          {row("Tổng cước", fee === undefined ? "Chưa có" : <Money value={-fee} />)}
          {row(
            <span className="font-semibold text-foreground">Thanh toán cho người gửi</span>,
            fee === undefined || feePending ? (
              "Chưa có"
            ) : (
              <Money value={o.codAmount - fee} className="text-base font-semibold" />
            ),
          )}
        </dl>
        <dl className="grid grid-cols-2 gap-2">
          {tile(Weight, "Khối lượng", parcel.weight.trim() === "" ? "Theo cài đặt SPX" : `${parcel.weight} gram`)}
          {tile(ShieldCheck, "Giá trị khai giá", <Money value={parseMoney(parcelForm(o, parcel).declared) ?? 0} />)}
        </dl>
      </Section>
      {canQuote && (
        <Section
          title="Bảng giá vận chuyển"
          className="flex flex-col gap-4"
          aside={<LockedMenu items={["Hãng khác", "Mã khuyến mại của hãng"]} />}
        >
          <ParcelFields value={parcel} disabled={locked} onChange={change} />
          {board.invalid && (
            <p className="text-destructive">
              Khối lượng và phí chưa đúng. Kích thước điền đủ dài, rộng, cao hoặc bỏ trống cả ba.
            </p>
          )}
          {!feeKnown && common.failed && (
            <p role="alert" className="text-destructive">
              Chưa đọc được mức phí khi khách từ chối ở Cài đặt nên chưa hỏi giá SPX. Tải lại trang, hoặc tự bật, tắt
              mục đó ở trên.
            </p>
          )}
          <QuoteTable b={board} disabled={locked} />
          {problem !== null && (
            <p
              role="alert"
              className={cn(
                "rounded-lg px-3 py-2",
                unsure ? "bg-st-amber-bg text-st-amber-fg" : "bg-st-red-bg text-st-red-fg",
              )}
            >
              {problem}
            </p>
          )}
          {can(PERM.shipmentShip) && (!waiting || can(PERM.orderConfirm)) && (
            <Button
              size="lg"
              className="h-11 self-end max-md:w-full md:min-w-56"
              disabled={!feeKnown || ready === null || feePending || board.problem !== null || locked}
              onClick={() => {
                setAsking(true);
              }}
            >
              {ship.pending ? <Spinner /> : <Truck />} Gửi hãng vận chuyển
            </Button>
          )}
        </Section>
      )}
      {asking && (
        <Popup
          icon={Truck}
          title={`Gửi đơn ${o.code} sang ${carrier}`}
          text={`Xem lại lần cuối. Có thể hủy vận đơn khi ${carrier} chưa lấy hàng.`}
          onClose={() => {
            setAsking(false);
          }}
        >
          <PopupBody>
            <div className="rounded-lg border px-3 py-2.5">
              <div className="flex flex-wrap gap-x-3">
                <span className="font-semibold">{o.shipAddress?.name}</span>
                <span className="tabular-nums">{displayPhone(o.shipAddress?.phone ?? "")}</span>
              </div>
              <div className="text-small text-foreground-mid">{areaText(o)}</div>
            </div>
            <dl className="flex flex-col gap-2">
              {waiting && row("Xác nhận đơn", "Tự xác nhận trước khi gửi")}
              {row("Dịch vụ", <span className="font-semibold">{ready?.quote.serviceName ?? carrier}</span>)}
              {row("Tổng cước", <Money value={fee ?? 0} />)}
              {parcel.partial && row("Giao hàng một phần", "Có")}
              {parcel.feeOnRefuse !== "" &&
                row("Phí khi khách từ chối", formatMoney(parseMoney(parcel.feeOnRefuse) ?? 0))}
              {row("Thanh toán cho người gửi", <Money value={o.codAmount - (fee ?? 0)} />)}
            </dl>
            <div className="flex items-center justify-between gap-4 rounded-lg bg-st-green-bg px-4 py-3">
              <span className="font-semibold text-st-green-fg">Thu người nhận</span>
              <Money
                value={o.codAmount}
                className="text-2xl font-bold tracking-tight text-st-green-fg [&>span]:text-st-green-fg"
              />
            </div>
            {o.paymentAttempt?.status === "pending" && (
              <p role="alert" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
                Đơn đang có link thanh toán chờ khách chuyển khoản. Gửi hãng thì link tự hủy, {carrier} thu đủ{" "}
                {formatMoney(o.codAmount)} khi giao.
              </p>
            )}
          </PopupBody>
          <PopupFooter
            confirm={ready === null ? "Gửi hãng" : `Gửi ${carrier}`}
            icon={Truck}
            onCancel={() => {
              setAsking(false);
            }}
            onConfirm={() => {
              setAsking(false);
              void send();
            }}
          />
        </Popup>
      )}
    </div>
  );
}
