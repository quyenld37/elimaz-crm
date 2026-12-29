// Thêm việc (việc 1): chọn khách, việc gì, hạn, ghi chú.
import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { toast } from "sonner";
import { useWriteAction } from "../../../app/idempotency";
import { useNow } from "../../../app/useNow";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { DateField, PickField, Popup, PopupBody, PopupError, PopupFooter, toKey } from "../../../shared/khung";
import { createCareTask } from "./careApi";
import { ADD_KINDS, KIND_TEXT } from "./careRules";
import type { CareKind } from "../../../api";
import { CustomerPick, type Who } from "./CustomerPick";
import { useCareReload } from "./useCare";

const KIND_OPTIONS = ADD_KINDS.map((id) => ({ id, name: KIND_TEXT[id] }));

export function TaskForm({ onClose }: { onClose: () => void }) {
  const reload = useCareReload();
  const today = toKey(new Date(useNow()));
  const [who, setWho] = useState<Who | null>(null);
  const [kind, setKind] = useState<CareKind>();
  const [day, setDay] = useState(today);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const save = useWriteAction(createCareTask);
  const noteMissing = kind === "other" && note.trim() === "";
  const submit = async () => {
    setTried(true);
    if (who === null || kind === undefined || day === "" || noteMissing) return;
    const r = await save.run({
      customerId: who.id,
      kind,
      dueDay: day,
      ...(note.trim() === "" ? {} : { note: note.trim() }),
    });
    if (!r.ok) return;
    toast.success(`Đã thêm việc cho ${who.name}`);
    void reload();
    onClose();
  };
  return (
    <Popup
      icon={CalendarPlus}
      title="Thêm việc"
      text="Việc chăm sóc một khách"
      busy={save.pending}
      dirty={who !== null || note !== ""}
      onClose={onClose}
    >
      <PopupBody>
        <CustomerPick id="cs-khach" who={who} busy={save.pending} missing={tried && who === null} onPick={setWho} />
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <PickField
              label="Việc gì *"
              empty="Chọn việc"
              value={kind ?? ""}
              options={KIND_OPTIONS}
              disabled={save.pending}
              className="max-md:data-[size=default]:h-11"
              onChange={(v) => {
                setKind(ADD_KINDS.find((k) => k === v));
              }}
            />
            {tried && kind === undefined && <FieldError>Chọn việc cần làm</FieldError>}
          </div>
          <Field className="gap-1.5" data-invalid={tried && day === ""}>
            <FieldLabel htmlFor="cs-han">Hạn *</FieldLabel>
            <DateField id="cs-han" label="Hạn" min={today} disabled={save.pending} value={day} onChange={setDay} />
            {tried && day === "" && <FieldError>Chọn ngày cần làm</FieldError>}
          </Field>
        </div>
        <Field className="gap-1.5" data-invalid={tried && noteMissing}>
          <FieldLabel htmlFor="cs-ghi-chu">{kind === "other" ? "Ghi chú *" : "Ghi chú"}</FieldLabel>
          <Textarea
            id="cs-ghi-chu"
            maxLength={500}
            placeholder="VD: Khách dặn báo khi có màu be size M"
            disabled={save.pending}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
          />
          {tried && noteMissing && <FieldError>Ghi rõ việc cần làm</FieldError>}
        </Field>
        {save.message !== null && <PopupError>{save.message}</PopupError>}
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={save.pending} onConfirm={() => void submit()} onCancel={onClose} />
    </Popup>
  );
}
