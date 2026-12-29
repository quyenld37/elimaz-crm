// Nhận hàng về kho (plan 7c và phiếu trả Chờ nhận hàng): mỗi món chia thành tốt, hỏng, thiếu; tổng phải bằng số trên
// phiếu. Hàng hãng chở về thì chưa thu tiền nên không hoàn; phiếu của khách thì trả tiền ngay tại đây.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { PackageCheck } from "lucide-react";
import { toast } from "sonner";
import { receiveReturn, type Order, type ReceiveReturnRequest, type Return } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  ErrorBlock,
  INPUT,
  LoadingLines,
  Money,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Thumb,
  formatCount,
  isConflict,
  thumbSrc,
  PERM,
  usePerms,
} from "../../shared/khung";
import { TEXT_CONFLICT, failToast } from "./orderActions";
import { ORDER_TOPIC, useReturn } from "./orderData";
import {
  EMPTY_SPLIT,
  QTY_KEYS,
  QTY_TEXT,
  checkReceive,
  fromCarrier,
  receiveEffects,
  receiveLines,
  type Split,
} from "./receiveRules";
import { PayMethodPick, usePayRefund, type PayMethod } from "./refund";
import { returnNotice } from "./returnRules";

export function ReceiveReturn({ o, returnId, onClose }: { o: Order; returnId?: string; onClose: () => void }) {
  const open = (o.returns ?? []).find((r) =>
    returnId === undefined
      ? r.kind === "carrier_return" && (r.status === "requested" || r.status === "received")
      : r.id === returnId,
  );
  return (
    <Popup
      icon={PackageCheck}
      size="md"
      title={`Nhận hàng ${open?.kind === "customer_return" ? "khách trả" : "hoàn"}, đơn ${o.code}`}
      text="Đếm hàng thực nhận. Chỉ hàng tốt vào kho bán lại."
      onClose={onClose}
    >
      {open === undefined ? (
        <PopupBody>
          <p>Đơn này không có phiếu nào đang chờ nhận hàng.</p>
        </PopupBody>
      ) : (
        <Load o={o} returnId={open.id} onClose={onClose} />
      )}
    </Popup>
  );
}

function Load({ o, returnId, onClose }: { o: Order; returnId: string; onClose: () => void }) {
  const q = useReturn(o.id, returnId);
  if (q.data !== undefined) return <Body o={o} ret={q.data} onClose={onClose} />;
  return (
    <PopupBody>
      {q.isError ? <ErrorBlock error={q.error} what="phiếu hoàn" onRetry={() => void q.refetch()} /> : <LoadingLines />}
    </PopupBody>
  );
}

function Body({ o, ret, onClose }: { o: Order; ret: Return; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = usePerms();
  // Đa số hàng về còn tốt: điền sẵn tốt = đủ số, chỉ sửa món hỏng hoặc thiếu.
  const [splits, setSplits] = useState<ReadonlyMap<string, Split>>(
    () => new Map(ret.items.map((it) => [it.orderItemId, { ...EMPTY_SPLIT, sellable: String(it.qty) }])),
  );
  const [method, setMethod] = useState<PayMethod>("Tiền mặt");
  const [received, setReceived] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const pay = usePayRefund();
  const write = useWriteAction((key, body: ReceiveReturnRequest) =>
    unwrap(receiveReturn({ path: { returnId: ret.id }, body, headers: { "Idempotency-Key": key } })),
  );
  const itemOf = (id: string) => o.items.find((x) => x.id === id);
  const check = checkReceive(ret, splits, (id) => itemOf(id)?.sku ?? "sản phẩm");
  const owes = !fromCarrier(ret) && ret.refundAmount > 0;
  // Hàng khách trả chỉ nhận khi đơn gốc đã Thành công; nhận xong rồi (còn ghi hoàn tiền) thì không nhắc nữa.
  const notice = fromCarrier(ret) || received ? null : returnNotice(o.label ?? "new", o.returns ?? []);
  const canPay = owes && can(PERM.refundRecord);
  const busy = write.pending || paying;

  const submit = async () => {
    setPayError(null);
    if (!received) {
      const r = await write.run({ version: ret.version, lines: receiveLines(ret, splits) });
      if (!r.ok) {
        failToast(`Chưa nhận được hàng của đơn ${o.code}`, r.error);
        if (isConflict(r.error)) void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
        return;
      }
      setReceived(true);
      void qc.invalidateQueries({ queryKey: queryKey("catalog.changed") });
    }
    if (canPay) {
      setPaying(true);
      const e = await pay(o.id, ret.id, method);
      setPaying(false);
      if (e !== null) {
        setPayError(e);
        toast.warning("Đã nhận hàng, chưa ghi được hoàn tiền", { description: e, duration: 10_000 });
        return;
      }
    }
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    toast.success(`Đã nhận hàng của đơn ${o.code}`);
    onClose();
  };

  return (
    <>
      <PopupBody className="gap-4">
        {notice !== null && <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">{notice}</p>}
        {ret.items.map((it) => {
          const item = itemOf(it.orderItemId);
          const sp = splits.get(it.orderItemId) ?? EMPTY_SPLIT;
          return (
            <div key={it.orderItemId} className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Thumb src={thumbSrc(item?.thumbnail)} />
                <div className="min-w-0">
                  <div className="line-clamp-2 font-medium">{item?.name ?? "Sản phẩm đã đổi"}</div>
                  <div className="text-xs text-muted-foreground">
                    {item?.sku} · gửi đi {formatCount(it.qty)}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:w-60">
                {QTY_KEYS.map((k) => (
                  <Field key={k} className="gap-1">
                    <FieldLabel htmlFor={`${it.orderItemId}-${k}`} className="text-xs">
                      {QTY_TEXT[k]}
                    </FieldLabel>
                    <Input
                      id={`${it.orderItemId}-${k}`}
                      inputMode="numeric"
                      placeholder="0"
                      className={`${INPUT} text-center tabular-nums`}
                      aria-invalid={check.badLines.has(it.orderItemId)}
                      disabled={busy || received}
                      value={sp[k]}
                      onChange={(e) => {
                        const next = { ...sp, [k]: e.target.value };
                        setSplits((m) => new Map(m).set(it.orderItemId, next));
                      }}
                    />
                  </Field>
                ))}
              </div>
            </div>
          );
        })}
        {check.message !== null ? (
          <PopupError>{check.message}</PopupError>
        ) : (
          <ul className="flex flex-col gap-1 rounded-lg bg-muted px-3 py-2.5 text-small">
            {receiveEffects(ret, check.totals).map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}
        {fromCarrier(ret) && <p className="text-muted-foreground">Chưa thu tiền khách nên không phải hoàn tiền.</p>}
        {owes && (
          <div className="flex flex-col gap-3 rounded-lg bg-muted p-3">
            <div className="flex items-baseline justify-between">
              <span className="font-semibold">Cần trả khách</span>
              <Money value={ret.refundAmount} className="text-base font-semibold" />
            </div>
            {canPay ? (
              <PayMethodPick value={method} disabled={busy} onChange={setMethod} />
            ) : (
              <p className="text-muted-foreground">Bạn chưa có quyền ghi hoàn tiền, người có quyền sẽ ghi sau.</p>
            )}
          </div>
        )}
        {write.message !== null && <PopupError>{isConflict(write.error) ? TEXT_CONFLICT : write.message}</PopupError>}
        {payError !== null && (
          <p role="alert" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
            Hàng đã vào kho. Chưa ghi hoàn tiền: {payError}
          </p>
        )}
      </PopupBody>
      <PopupFooter
        cancel={received ? "Đóng" : "Hủy"}
        confirm={received ? "Ghi lại hoàn tiền" : "Lưu"}
        busy={busy}
        disabled={!check.ok || notice !== null || !can(PERM.returnReceive)}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </>
  );
}
