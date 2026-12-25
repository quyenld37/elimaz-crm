// Thêm nhắc việc cho chính mình trên hội thoại này.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AlarmClock } from "lucide-react";
import { toast } from "sonner";
import { createReminder } from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { useNow } from "../../../app/useNow";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { INPUT, Popup, PopupBody, PopupError, PopupFooter } from "../../../shared/khung";
import { idem } from "../conversation/messageWrites";
import { timeError } from "./infoRules";
import { remindersKey } from "./keys";
import { localInputToIso } from "./labels";

export function ReminderDialog({
  conversationId,
  customerName,
  onClose,
}: {
  conversationId: string;
  customerName: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [at, setAt] = useState("");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const now = useNow();
  const error = tried || at !== "" ? timeError(at, now) : null;
  const write = useWriteAction((key, b: { id: string; remindAt: string; note: string }) =>
    unwrap(
      createReminder({
        path: { id: b.id },
        body: { remindAt: b.remindAt, ...(b.note === "" ? {} : { note: b.note }) },
        headers: idem(key),
      }),
    ),
  );
  const save = async () => {
    setTried(true);
    const remindAt = localInputToIso(at);
    if (remindAt === null || timeError(at, Date.now()) !== null) return;
    const r = await write.run({ id: conversationId, remindAt, note: note.trim() });
    if (!r.ok) return;
    toast.success("Đã thêm nhắc việc");
    void qc.invalidateQueries({ queryKey: remindersKey(conversationId) });
    onClose();
  };
  return (
    <Popup icon={AlarmClock} title="Thêm nhắc việc" text={customerName} busy={write.pending} onClose={onClose}>
      <PopupBody>
        <Field className="gap-1.5" data-invalid={error !== null}>
          <FieldLabel htmlFor="nhac-luc">Nhắc lúc</FieldLabel>
          <Input
            id="nhac-luc"
            type="datetime-local"
            className={INPUT}
            disabled={write.pending}
            aria-invalid={error !== null}
            value={at}
            onChange={(e) => {
              setAt(e.target.value);
              write.reset();
            }}
          />
          {error !== null && <FieldError>{error}</FieldError>}
        </Field>
        <Field className="gap-1.5">
          <FieldLabel htmlFor="nhac-viec">Việc cần làm</FieldLabel>
          <Textarea
            id="nhac-viec"
            maxLength={500}
            placeholder="VD: Nhắn khách khi hàng về"
            disabled={write.pending}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              write.reset();
            }}
          />
        </Field>
        {write.message !== null && <PopupError>{write.message}</PopupError>}
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={write.pending} onCancel={onClose} onConfirm={() => void save()} />
    </Popup>
  );
}
