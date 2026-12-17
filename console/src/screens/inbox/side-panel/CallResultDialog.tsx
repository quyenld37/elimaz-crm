// Hộp thoại kết quả cuộc gọi (Task 176; mockup khung-ben-phai.html trạng thái C "ket-qua-goi"; HV30; CH17 phía màn
// hình): sáu kết quả; "Hẹn gọi lại" bắt buộc chọn giờ (báo tại ô, không gửi) — máy chủ tự tạo nhắc việc cho người gọi;
// ghi chú tùy chọn → createCallLog (gắn hội thoại này). Chưa chọn kết quả thì nút Lưu khóa.
import { useState } from "react";
import { createCallLog, type CallOutcome, type CreateCallLogRequest } from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { CALL_OUTCOMES, CALL_OUTCOME_TEXT, localInputToIso } from "./labels";
import { timeError } from "./ReminderForm";
import { TimeField } from "./TimeField";
import { Button, Dialog, RadioGroup, Textarea, Label } from "../../../ui";

const MAX_NOTE = 1000;

export interface CallResultDialogProps {
  customerId: string;
  conversationId: string;
  /** Dòng trên đầu hộp thoại: tên khách · SĐT. */
  who: string;
  onSaved: () => void;
  onClose: () => void;
}

export function CallResultDialog({ customerId, conversationId, who, onSaved, onClose }: CallResultDialogProps) {
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [at, setAt] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const write = useWriteAction((key, body: CreateCallLogRequest) =>
    unwrap(createCallLog({ path: { id: customerId }, body, headers: { "Idempotency-Key": key } })),
  );
  const save = async () => {
    if (outcome === null) return;
    let callbackAt: string | null = null;
    if (outcome === "callback") {
      const e = timeError(at, Date.now(), "Chọn giờ gọi lại.");
      setErr(e);
      callbackAt = localInputToIso(at);
      if (e !== null || callbackAt === null) return;
    }
    const n = note.trim();
    const r = await write.run({
      outcome,
      conversationId,
      ...(callbackAt === null ? {} : { callbackAt }),
      ...(n === "" ? {} : { note: n }),
    });
    if (r.ok) onSaved();
  };
  return (
    <Dialog
      open
      title="Kết quả cuộc gọi"
      onClose={onClose}
      busy={write.pending}
      footer={
        <>
          <Button onClick={onClose}>Hủy</Button>
          <Button
            variant="primary"
            disabled={outcome === null || write.pending}
            onClick={() => {
              void save();
            }}
          >
            Lưu
          </Button>
        </>
      }
    >
      <p className="small muted">{who}</p>
      <RadioGroup
        legend="Kết quả"
        hideLegend
        autoFocusFirst
        value={outcome ?? ""}
        onChange={(o) => {
          const hit = CALL_OUTCOMES.find((x) => x === o);
          if (hit !== undefined) setOutcome(hit);
          setErr(null);
        }}
        options={CALL_OUTCOMES.map((o) => ({ value: o, label: CALL_OUTCOME_TEXT[o] }))}
      />
      {outcome === "callback" && (
        <TimeField
          label="Gọi lại lúc *"
          value={at}
          error={err}
          onChange={(v) => {
            setAt(v);
            setErr(null);
          }}
        />
      )}
      <Label className="field">
        <span>Ghi chú</span>
        <Textarea
          className="input"
          placeholder="VD: Khách hẹn nhận hàng chiều mai"
          style={{ minHeight: 64 }}
          maxLength={MAX_NOTE}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
      </Label>
      {write.message !== null && (
        <p className="err-text" role="alert">
          {write.message}
        </p>
      )}
      <p className="xs muted">
        Lưu vào hồ sơ khách và hội thoại này; &quot;Hẹn gọi lại&quot; tự tạo nhắc việc cho bạn.
      </p>
    </Dialog>
  );
}
