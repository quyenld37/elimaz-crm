// Ghi kết quả cuộc gọi. "Hẹn gọi lại" phải chọn giờ; máy chủ tự tạo nhắc việc.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { PhoneCall } from "lucide-react";
import { toast } from "sonner";
import { createCallLog, type CallOutcome, type CreateCallLogRequest } from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { useNow } from "../../../app/useNow";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { INPUT, Popup, PopupBody, PopupError, PopupFooter } from "../../../shared/khung";
import { idem } from "../conversation/messageWrites";
import { callBody, callTimeError } from "./infoRules";
import { callsKey, remindersKey } from "./keys";
import { CALL_OUTCOMES, CALL_OUTCOME_TEXT } from "./labels";

export function CallDialog({
  customerId,
  customerName,
  conversationId,
  onClose,
}: {
  customerId: string;
  customerName: string;
  conversationId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [outcome, setOutcome] = useState<CallOutcome>();
  const [at, setAt] = useState("");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const now = useNow();
  const error = outcome !== undefined && (tried || at !== "") ? callTimeError(outcome, at, now) : null;
  const write = useWriteAction((key, b: { id: string; body: CreateCallLogRequest }) =>
    unwrap(createCallLog({ path: { id: b.id }, body: b.body, headers: idem(key) })),
  );
  const change = () => {
    write.reset();
  };
  const save = async () => {
    setTried(true);
    if (outcome === undefined || callTimeError(outcome, at, Date.now()) !== null) return;
    const r = await write.run({ id: customerId, body: callBody(outcome, note, at, conversationId) });
    if (!r.ok) return;
    toast.success(outcome === "callback" ? "Đã ghi cuộc gọi và tạo nhắc việc" : "Đã ghi kết quả cuộc gọi");
    void qc.invalidateQueries({ queryKey: callsKey(conversationId) });
    void qc.invalidateQueries({ queryKey: remindersKey(conversationId) });
    onClose();
  };
  return (
    <Popup icon={PhoneCall} title="Ghi kết quả cuộc gọi" text={customerName} busy={write.pending} onClose={onClose}>
      <PopupBody>
        <RadioGroup
          aria-label="Kết quả cuộc gọi"
          value={outcome ?? ""}
          onValueChange={(v) => {
            setOutcome(CALL_OUTCOMES.find((o) => o === v));
            change();
          }}
          disabled={write.pending}
          className="grid grid-cols-2 gap-2"
        >
          {CALL_OUTCOMES.map((o) => (
            <Label
              key={o}
              className="gap-2.5 rounded-lg border px-3 py-2.5 font-normal has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary-soft"
            >
              <RadioGroupItem value={o} />
              {CALL_OUTCOME_TEXT[o]}
            </Label>
          ))}
        </RadioGroup>
        {outcome === "callback" && (
          <Field className="gap-1.5" data-invalid={error !== null}>
            <FieldLabel htmlFor="goi-lai-luc">Gọi lại lúc</FieldLabel>
            <Input
              id="goi-lai-luc"
              type="datetime-local"
              className={INPUT}
              disabled={write.pending}
              aria-invalid={error !== null}
              value={at}
              onChange={(e) => {
                setAt(e.target.value);
                change();
              }}
            />
            {error !== null && <FieldError>{error}</FieldError>}
          </Field>
        )}
        <Field className="gap-1.5">
          <FieldLabel htmlFor="goi-ghi-chu">Ghi chú</FieldLabel>
          <Textarea
            id="goi-ghi-chu"
            maxLength={1000}
            placeholder="VD: Khách hẹn chiều mai lấy hàng"
            disabled={write.pending}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              change();
            }}
          />
        </Field>
        {write.message !== null && <PopupError>{write.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Lưu"
        busy={write.pending}
        disabled={outcome === undefined}
        onCancel={onClose}
        onConfirm={() => void save()}
      />
    </Popup>
  );
}
