// Gắn giao dịch không khớp vào một đơn: tìm theo ID đơn hoặc SĐT, xem trước tiền của đơn sau khi gắn. Chữ gõ có thể là SĐT
// nên chỉ nằm trong bộ nhớ, không lên đường link.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link2, X } from "lucide-react";
import { toast } from "sonner";
import { listOrders, type Order } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { INPUT, Money, PopupError, Suggest, formatDate, formatMoney, useDebounced } from "../../shared/khung";
import { cn } from "cn";
import { ORDER_TOPIC, useOrder } from "../don/orderData";
import { Line } from "./PayLine";
import { attachBankTransaction } from "./pendingApi";
import { attachOutcome, moneyAfter } from "./reviewRules";
import { reasonText } from "./txnRules";
import { OrderPart, TxnPopup, useTxnWrite, type JobProps } from "./TxnPopup";

type Picked = Pick<Order, "id" | "code">;

/** Câu "sau khi gắn"; `more`: dòng còn ở lại Cần xử lý với lý do mới. */
function resultOf(o: Order, amount: number): { text: string; more: boolean } {
  const { cod, excess } = moneyAfter(o, amount);
  switch (attachOutcome(o, amount)) {
    case "paid":
      return { text: "Không gắn được", more: false };
    case "full":
      return { text: "Trả đủ, thu hộ 0đ", more: false };
    case "short":
      return { text: `Còn thiếu ${formatMoney(cod)}`, more: true };
    case "over":
      return { text: `Trả đủ, thừa ${formatMoney(excess)} phải hoàn khách`, more: true };
    case "cancelled":
      return { text: "Đơn đã hủy, chọn tiếp khôi phục hoặc hoàn tiền", more: true };
    case "shipped":
      return { text: "Đơn đã gửi hãng, thu hộ không đổi, phải hoàn khách", more: true };
  }
}

export function AttachDialog({ t, onClose }: JobProps) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const write = useTxnWrite(attachBankTransaction, "Chưa gắn được vào đơn");
  const q = useOrder(picked?.id ?? "", picked !== null);
  const o = picked === null ? undefined : q.data;
  const result = o === undefined ? undefined : resultOf(o, t.amount);
  const paid = o !== undefined && attachOutcome(o, t.amount) === "paid";
  const submit = async () => {
    if (picked === null) return;
    const r = await write.run({ id: t.id, orderId: picked.id, version: t.version });
    if (!r.ok) return;
    const { state, reviewReason } = r.data;
    if (state === "review" && reviewReason !== undefined) {
      toast.warning(`Đã gắn vào đơn ${picked.code}, còn phải xử lý tiếp`, { description: reasonText(reviewReason) });
    } else toast.success(`Đã gắn ${formatMoney(t.amount)} vào đơn ${picked.code}`);
    onClose();
  };
  return (
    <TxnPopup
      t={t}
      icon={Link2}
      title="Gắn giao dịch vào đơn"
      text="Khách ghi sai hoặc thiếu mã chuyển khoản"
      after={
        result === undefined || paid
          ? []
          : [
              "Tiền ghi vào lịch sử thanh toán của đơn",
              result.more ? "Dòng này ở lại Cần xử lý với lý do mới" : "Dòng này rời tab Cần xử lý",
            ]
      }
      confirm={picked === null ? "Gắn vào đơn" : `Gắn vào đơn ${picked.code}`}
      disabled={o === undefined || paid || q.isFetching}
      dirty={picked !== null}
      write={write}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <OrderPick picked={picked} busy={write.pending} onPick={setPicked} />
      {picked !== null && (
        <OrderPart q={q}>
          {(order) => (
            <>
              <dl className="flex flex-col gap-2">
                <Line k="Tổng đơn">
                  <Money value={order.grandTotal} />
                </Line>
                <Line k="Đã trả">
                  <Money value={order.prepaidTotal ?? 0} />
                </Line>
                <Line k="Còn phải thu">
                  <Money value={order.codAmount} />
                </Line>
                {!paid && result !== undefined && (
                  <Line k="Sau khi gắn">
                    <span className={cn("font-semibold", result.more ? "text-st-amber-fg" : "text-st-green-fg")}>
                      {result.text}
                    </span>
                  </Line>
                )}
              </dl>
              {paid && (
                <PopupError>Đơn đã trả đủ {formatMoney(order.prepaidTotal ?? 0)}, không gắn thêm được.</PopupError>
              )}
            </>
          )}
        </OrderPart>
      )}
    </TxnPopup>
  );
}

function OrderPick({
  picked,
  busy,
  onPick,
}: {
  picked: Picked | null;
  busy: boolean;
  onPick: (o: Picked | null) => void;
}) {
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const ready = q.length >= 3;
  const hits = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "list", "attach", q),
    enabled: ready,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listOrders({ query: { q, limit: 10 } })),
  });
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="gan-don">ID đơn hoặc SĐT</FieldLabel>
      {picked === null ? (
        <Suggest
          id="gan-don"
          look="search"
          className={INPUT}
          placeholder="VD: DH26009001 hoặc 0900000001"
          disabled={busy}
          value={text}
          onValue={setText}
          // Đơn khách trả hàng không thu tiền.
          items={ready && !hits.isError ? hits.data?.items.filter((o) => o.kind === undefined) : undefined}
          loading={ready && hits.isFetching}
          empty="Không có đơn nào khớp"
          itemKey={(o) => o.id}
          render={(o) => (
            <span className="flex w-full min-w-0 items-baseline justify-between gap-3">
              <span className="min-w-0">
                <span className="block font-semibold tabular-nums">{o.code}</span>
                <span className="block truncate text-xs text-foreground-mid">
                  {o.customerName} · {formatDate(o.createdAt)}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <Money value={o.codAmount} />
                <span className="block text-xs text-foreground-mid">còn phải thu</span>
              </span>
            </span>
          )}
          onPick={(o) => {
            onPick({ id: o.id, code: o.code });
            setText("");
          }}
        />
      ) : (
        <div className="flex min-h-9 items-center gap-2 rounded-lg border border-input bg-muted py-1 pr-1 pl-3 max-md:min-h-11">
          <span className="min-w-0 flex-1 font-semibold tabular-nums">{picked.code}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Chọn đơn khác"
            disabled={busy}
            onClick={() => {
              onPick(null);
            }}
          >
            <X />
          </Button>
        </div>
      )}
      {hits.isError && picked === null && <FieldError>Chưa tìm được đơn. Gõ lại để thử.</FieldError>}
    </Field>
  );
}
