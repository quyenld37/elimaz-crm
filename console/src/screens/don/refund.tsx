// Ghi đã trả tiền cho khách sau khi nhận hàng trả: máy chủ tạo khoản phải hoàn lúc nhận hàng, ở đây trả đủ khoản đó.
import { listRefundObligations, payRefundObligation, type PayRefundObligationRequest } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Lock } from "lucide-react";

export type PayMethod = "Tiền mặt" | "Chuyển khoản";
const METHODS: readonly PayMethod[] = ["Tiền mặt", "Chuyển khoản"];
/** Cách trả gửi máy chủ: transfer thì phiếu chi giữ tài khoản nhận hoàn đang lưu của khách. */
export const PAY_METHOD: Record<PayMethod, NonNullable<PayRefundObligationRequest["method"]>> = {
  "Tiền mặt": "cash",
  "Chuyển khoản": "transfer",
};

/** Trả khoản phải hoàn của phiếu; null: xong (hoặc không còn gì phải trả), chữ: câu lỗi. */
export function usePayRefund() {
  const pay = useWriteAction((key, b: { id: string; body: PayRefundObligationRequest }) =>
    unwrap(payRefundObligation({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );
  return async (orderId: string, returnId: string, method: PayMethod): Promise<string | null> => {
    try {
      const { items } = await unwrap(listRefundObligations({ query: { orderId, status: "open" } }));
      const debt = items.find((d) => d.returnId === returnId && d.status === "open");
      if (debt === undefined) return null;
      const r = await pay.run({ id: debt.id, body: { amount: debt.amount - debt.paidAmount, reference: method } });
      return r.ok ? null : errorMessage(r.error);
    } catch (e) {
      return errorMessage(e);
    }
  };
}

export function PayMethodPick({
  value,
  disabled,
  onChange,
}: {
  value: PayMethod;
  disabled: boolean;
  onChange: (m: PayMethod) => void;
}) {
  return (
    <RadioGroup
      aria-label="Cách trả tiền"
      className="flex flex-wrap gap-4"
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        const m = METHODS.find((x) => x === v);
        if (m !== undefined) onChange(m);
      }}
    >
      {METHODS.map((m) => (
        <Label key={m} className="min-h-9 font-normal">
          <RadioGroupItem value={m} /> {m}
        </Label>
      ))}
      <Label className="min-h-9 font-normal text-muted-foreground">
        <RadioGroupItem value="khoa" disabled /> Quẹt thẻ <Lock aria-label="Đang khóa" className="size-3.5" />
      </Label>
    </RadioGroup>
  );
}
