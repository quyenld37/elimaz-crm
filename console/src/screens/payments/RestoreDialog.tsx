// Tiền về sau khi đơn đã hủy: khôi phục đơn kèm tiền. Xem trước hàng còn đủ không và đơn còn thu bao nhiêu; hết hàng thì nói
// đúng món thiếu và chuyển sang hoàn tiền.
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { Order } from "../../api";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Money, formatCount, formatMoney } from "../../shared/khung";
import { useItemStock, useOrder, useOrderWarehouse } from "../don/orderData";
import { Line } from "./PayLine";
import { restoreOrderFromTransaction } from "./pendingApi";
import { moneyAfter, restoreErrorText } from "./reviewRules";
import { OrderPart, TxnPopup, Warn, useTxnWrite, type JobProps } from "./TxnPopup";

export function RestoreDialog({ t, onClose, onRefund }: JobProps & { onRefund: () => void }) {
  const q = useOrder(t.orderId ?? "");
  const o = q.data;
  const short = (e: unknown) => restoreErrorText(e, o?.items ?? []);
  const write = useTxnWrite(restoreOrderFromTransaction, `Chưa khôi phục được đơn ${t.orderCode ?? ""}`, short);
  const gone = o !== undefined && o.label !== "cancelled";
  const noStock = write.error === null ? null : short(write.error);
  const submit = async () => {
    const r = await write.run({ id: t.id, version: t.version });
    if (!r.ok) return;
    toast.success(`Đã khôi phục đơn ${t.orderCode ?? ""}`, { description: "Đơn ở Đã xác nhận, tiền đã ghi vào đơn." });
    onClose();
  };
  const excess = o === undefined ? 0 : moneyAfter(o, t.amount).excess;
  return (
    <TxnPopup
      t={t}
      icon={RotateCcw}
      title={`Khôi phục đơn ${t.orderCode ?? ""}`}
      text="Tiền về sau khi đơn đã hủy hoặc quá hạn"
      after={[
        "Đơn về Đã xác nhận, giữ lại hàng từ kho",
        excess > 0
          ? `Tiền ghi vào đơn, phần thừa ${formatMoney(excess)} nằm ở Cần hoàn khách`
          : "Tiền ghi vào đơn, khoản phải hoàn của đơn được đóng",
        "Dòng này rời tab Cần xử lý",
      ]}
      confirm="Khôi phục đơn"
      disabled={o === undefined || gone}
      write={write}
      errorText={noStock}
      way={
        noStock !== null && (
          <Button variant="outline" className="self-start max-md:h-11" onClick={onRefund}>
            Hoàn tiền khách
          </Button>
        )
      }
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <OrderPart q={q}>
        {(order) =>
          gone ? (
            <Warn>Đơn không còn ở trạng thái đã hủy.</Warn>
          ) : (
            <Preview o={order} amount={t.amount} stale={noStock !== null} />
          )
        }
      </OrderPart>
    </TxnPopup>
  );
}

/** `stale`: máy chủ vừa báo hết hàng, số tồn đọc trước đó không còn đúng. */
function Preview({ o, amount, stale }: { o: Order; amount: number; stale: boolean }) {
  const stock = useItemStock(o.items, useOrderWarehouse(o));
  const { cod } = moneyAfter(o, amount);
  return (
    <dl className="flex flex-col gap-2">
      {o.items.map((it, i) => {
        const left = stale ? undefined : stock[i]?.data?.find((v) => v.variantId === it.variantId)?.available;
        return (
          left !== undefined && (
            <div key={it.id} className="flex flex-wrap justify-between gap-x-3">
              <dt className="min-w-0 text-muted-foreground">{it.name}</dt>
              <dd className={cn("shrink-0 tabular-nums", left < it.qty && "font-semibold text-st-red-fg")}>
                Còn {formatCount(left)}, đơn cần {formatCount(it.qty)}
              </dd>
            </div>
          )
        );
      })}
      <Line k="Tổng đơn">
        <Money value={o.grandTotal} />
      </Line>
      <Line k="Tiền đã nhận">
        <Money value={(o.prepaidTotal ?? 0) + amount} />
      </Line>
      <Line k="Thu hộ sau khi khôi phục">
        <Money value={cod} className="font-semibold" />
      </Line>
    </dl>
  );
}
