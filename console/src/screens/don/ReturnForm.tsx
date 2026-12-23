// Phiếu trả hàng (plan 7d): khách đã nhận và trả tiền rồi mới trả. Lưu gồm tạo phiếu, nhận hàng vào kho, ghi tiền hoàn;
// bước nào xong thì nhớ lại, lỗi ở bước sau chỉ làm tiếp bước đó, không tạo phiếu thứ hai.
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { createReturn, getReturn, receiveReturn, type Order, type ReceiveReturnRequest, type Return } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import {
  ErrorBlock,
  INPUT,
  LoadingLines,
  LockedItems,
  Money,
  Popup,
  PopupBody,
  PopupFooter,
  Thumb,
  formatCount,
  moneyInput,
  parseMoney,
  thumbSrc,
  usePerms,
} from "../../shared/khung";
import { ORDER_TOPIC, entityMeta } from "./orderData";
import type { NewReturn } from "./pendingApi";
import { parseQty } from "./receiveRules";
import { PayMethodPick, usePayRefund, type PayMethod } from "./refund";
import { failToast } from "./orderActions";
import { returnableLines, type ReturnableLine } from "./returnRules";

export function ReturnForm({ o, onClose }: { o: Order; onClose: () => void }) {
  // Phiếu cũ của đơn: để biết mỗi món còn trả được bao nhiêu.
  const old = useQueries({
    queries: (o.returns ?? []).map((r) => ({
      queryKey: queryKey(ORDER_TOPIC, "return", r.id),
      meta: entityMeta(o.id),
      queryFn: () => unwrap(getReturn({ path: { returnId: r.id } })),
    })),
  });
  const failed = old.find((q) => q.isError);
  return (
    <Popup
      icon={Undo2}
      size="lg"
      title={`Tạo phiếu trả hàng, đơn ${o.code}`}
      text={[o.customer?.fullName, "chọn sản phẩm khách trả và số lượng"].filter((x) => x !== undefined).join(", ")}
      onClose={onClose}
    >
      {failed !== undefined ? (
        <PopupBody>
          <ErrorBlock error={failed.error} what="phiếu trả cũ của đơn" onRetry={() => void failed.refetch()} />
        </PopupBody>
      ) : old.some((q) => q.data === undefined) ? (
        <PopupBody>
          <LoadingLines />
        </PopupBody>
      ) : (
        <Body
          o={o}
          lines={returnableLines(
            o.items,
            old.flatMap((q) => q.data ?? []),
          )}
          onClose={onClose}
        />
      )}
    </Popup>
  );
}

interface Pick {
  qty: string;
  damaged: string;
}

function Body({ o, lines: fresh, onClose }: { o: Order; lines: readonly ReturnableLine[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = usePerms();
  // Giữ số còn trả được của lúc mở: tạo phiếu xong đơn tải lại, số đó về 0 trong khi hộp còn mở.
  const [lines] = useState(fresh);
  const [picks, setPicks] = useState<ReadonlyMap<string, Pick>>(new Map());
  const [fee, setFee] = useState("");
  const [note, setNote] = useState("");
  const canReceive = can("order.return.receive");
  const [here, setHere] = useState(canReceive);
  const [method, setMethod] = useState<PayMethod>("Tiền mặt");
  const [saved, setSaved] = useState<{ ret: Return; received: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pay = usePayRefund();
  const create = useWriteAction((key, body: NewReturn) =>
    unwrap(createReturn({ path: { id: o.id }, body, headers: { "Idempotency-Key": key } })),
  );
  const receive = useWriteAction((key, b: { id: string; body: ReceiveReturnRequest }) =>
    unwrap(receiveReturn({ path: { returnId: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );

  const rows = lines.map((l) => {
    const pick = picks.get(l.item.id);
    const qty = pick === undefined ? 0 : (parseQty(pick.qty) ?? 0);
    const damaged = pick === undefined ? 0 : parseQty(pick.damaged);
    const bad =
      pick === undefined
        ? null
        : qty < 1 || qty > l.remaining
          ? `Trả từ 1 đến ${formatCount(l.remaining)}`
          : here && (damaged === null || damaged > qty)
            ? "Số hỏng lớn hơn số trả"
            : null;
    return { l, pick, qty, damaged: damaged ?? 0, bad, money: bad === null && qty > 0 ? l.refund(qty) : 0 };
  });
  const chosen = rows.filter((r) => r.pick !== undefined);
  const goods = chosen.reduce((n, r) => n + r.money, 0);
  const feeNum = fee.trim() === "" ? 0 : parseMoney(fee);
  const feeError = feeNum === null ? "Phí chưa đúng" : feeNum > goods ? "Phí lớn hơn tiền hàng trả" : null;
  const refund = goods - (feeNum ?? 0);
  const canPay = can("cash.refunds.record");
  const ok = chosen.length > 0 && chosen.every((r) => r.bad === null) && feeError === null;

  // Mới xong một phần: hộp còn mở để làm nốt.
  const part = (text: string) => {
    setError(text);
    toast.warning("Phiếu trả chưa xong", { description: text, duration: 10_000 });
  };
  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      let now = saved;
      if (now === null) {
        const r = await create.run({
          kind: "customer_return",
          lines: chosen.map((x) => ({ orderItemId: x.l.item.id, qty: x.qty })),
          ...(note.trim() === "" ? {} : { reason: note.trim() }),
          ...(feeNum === null || feeNum === 0 ? {} : { returnFee: feeNum }),
        });
        if (!r.ok) {
          setError(errorMessage(r.error));
          failToast("Chưa lưu được phiếu trả", r.error);
          return;
        }
        now = { ret: r.data, received: false };
        setSaved(now);
      }
      const { ret } = now;
      if (here && !now.received) {
        const r = await receive.run({
          id: ret.id,
          body: {
            version: ret.version,
            lines: chosen.map((x) => ({
              orderItemId: x.l.item.id,
              condition: x.damaged < x.qty ? ("sellable" as const) : ("damaged" as const),
              sellable: x.qty - x.damaged,
              damaged: x.damaged,
              missing: 0,
            })),
          },
        });
        if (!r.ok) {
          part(`Đã lưu phiếu ${ret.code}. Chưa nhận được hàng vào kho: ${errorMessage(r.error)}`);
          return;
        }
        now = { ret, received: true };
        setSaved(now);
      }
      if (here && refund > 0 && canPay) {
        const e = await pay(o.id, ret.id, method);
        if (e !== null) {
          part(`Đã lưu phiếu ${ret.code}, hàng đã vào kho. Chưa ghi hoàn tiền: ${e}`);
          return;
        }
      }
      toast.success(`Đã lưu phiếu trả ${ret.code}`);
      onClose();
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
      void qc.invalidateQueries({ queryKey: queryKey("catalog.changed") });
    }
  };

  const locked = busy || saved !== null;
  const set = (id: string, p: Pick | null) => {
    setPicks((m) => {
      const next = new Map(m);
      if (p === null) next.delete(id);
      else next.set(id, p);
      return next;
    });
  };
  return (
    <>
      <PopupBody className="gap-4">
        {rows.map(({ l, pick, bad, money }) => (
          <div key={l.item.id} className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center">
            <Label className="flex min-w-0 flex-1 items-center gap-3 font-normal">
              <Checkbox
                checked={pick !== undefined}
                disabled={locked || l.remaining === 0}
                onCheckedChange={(v) => {
                  set(l.item.id, v === true ? { qty: String(l.remaining), damaged: "0" } : null);
                }}
              />
              <Thumb src={thumbSrc(l.item.thumbnail)} />
              <span className="min-w-0">
                <span className="line-clamp-2 font-medium">{l.item.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {l.item.sku} · <Money value={l.item.unitPrice} /> · mua {formatCount(l.item.qty)}
                  {l.returned > 0 && `, đã trả ${formatCount(l.returned)}`}
                </span>
                {bad !== null && <span className="block text-xs text-destructive">{bad}</span>}
              </span>
            </Label>
            {pick !== undefined && (
              <div className="flex items-end gap-3 max-sm:pl-7">
                {(["qty", "damaged"] as const)
                  .filter((k) => k === "qty" || here)
                  .map((k) => (
                    <Field key={k} className="w-20 gap-1">
                      <FieldLabel htmlFor={`${l.item.id}-${k}`} className="text-xs">
                        {k === "qty" ? "SL trả" : "Bị hỏng"}
                      </FieldLabel>
                      <Input
                        id={`${l.item.id}-${k}`}
                        inputMode="numeric"
                        placeholder="0"
                        className={`${INPUT} text-center tabular-nums`}
                        aria-invalid={bad !== null}
                        disabled={locked}
                        value={pick[k]}
                        onChange={(e) => {
                          set(l.item.id, { ...pick, [k]: e.target.value });
                        }}
                      />
                    </Field>
                  ))}
                <div className="w-24 pb-2 text-right font-semibold max-md:pb-3">
                  <Money value={money} />
                </div>
              </div>
            )}
          </div>
        ))}
        <LockedItems items={["Sản phẩm mua mới (đổi hàng)"]} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-3">
            <Field className="gap-1.5" data-invalid={feeError !== null && chosen.length > 0}>
              <FieldLabel htmlFor="tra-phi">Phí trả hàng khách chịu</FieldLabel>
              <Input
                id="tra-phi"
                inputMode="numeric"
                placeholder="0"
                className={`${INPUT} tabular-nums`}
                disabled={locked}
                value={fee}
                onChange={(e) => {
                  setFee(e.target.value);
                }}
                onBlur={() => {
                  if (/^\d+$/u.test(fee)) setFee(moneyInput(Number(fee)));
                }}
              />
              {feeError !== null && chosen.length > 0 && <FieldError>{feeError}</FieldError>}
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="tra-ghi-chu">Ghi chú</FieldLabel>
              <Textarea
                id="tra-ghi-chu"
                placeholder="Lý do trả hàng, tình trạng hàng"
                rows={2}
                maxLength={500}
                disabled={locked}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
              />
            </Field>
          </div>
          <div className="flex flex-col gap-3 rounded-lg bg-muted p-3">
            <Label className="font-normal">
              <Checkbox
                checked={here}
                disabled={locked || !canReceive}
                onCheckedChange={(v) => {
                  setHere(v === true);
                }}
              />
              Đã nhận hàng, nhập kho luôn
            </Label>
            <Separator />
            <div className="flex items-baseline justify-between">
              <span className="font-semibold">Cần trả khách</span>
              <Money value={Math.max(0, refund)} className="text-base font-semibold" />
            </div>
            {!here ? (
              <p className="text-muted-foreground">Phiếu ở Chờ nhận hàng. Trả tiền khi nhận hàng.</p>
            ) : canPay ? (
              <PayMethodPick value={method} disabled={busy} onChange={setMethod} />
            ) : (
              <p className="text-muted-foreground">Bạn chưa có quyền ghi hoàn tiền, người có quyền sẽ ghi sau.</p>
            )}
          </div>
        </div>
        {error !== null && (
          <p
            role="alert"
            className={
              saved === null
                ? "rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg"
                : "rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg"
            }
          >
            {error}
          </p>
        )}
      </PopupBody>
      <PopupFooter
        cancel={saved === null ? "Hủy" : "Đóng"}
        confirm={saved === null ? "Lưu phiếu trả" : saved.received ? "Ghi lại hoàn tiền" : "Nhận lại hàng"}
        busy={busy}
        disabled={!ok}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </>
  );
}
