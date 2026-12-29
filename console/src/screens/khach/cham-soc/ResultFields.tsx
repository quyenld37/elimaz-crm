// Phần ghi kết quả chăm sóc: hình thức, kết quả liên hệ, phản hồi của khách, giờ hẹn, ghi chú. Dùng khi làm việc, ghi từ
// hồ sơ khách và sửa kết quả.
import { useState } from "react";
import { Headset, UserX } from "lucide-react";
import { useWriteAction } from "../../../app/idempotency";
import { useNow } from "../../../app/useNow";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DateTimeField, Popup, PopupBody, PopupError, PopupFooter, toKey } from "../../../shared/khung";
import { editCareResult, recordCareResult } from "./careApi";
import {
  CONTACTS,
  METHODS,
  METHOD_TEXT,
  afterSave,
  contactText,
  draftErrors,
  resultInput,
  type Draft,
} from "./careRules";
import type { CareResult, CareResultRequest, CareResultSaved, CareTask } from "../../../api";
import { useCareReasons, useCareReload } from "./useCare";

const CHOICE =
  "h-auto min-h-10 justify-start px-3 py-2 text-left whitespace-normal max-md:min-h-11 data-[state=on]:border-primary data-[state=on]:bg-primary-soft data-[state=on]:font-semibold data-[state=on]:text-primary-strong";

/** Kết quả đang chọn và lệnh lưu. `task` không có: ghi từ hồ sơ khách. `editing`: sửa kết quả đã ghi. */
export function useResult({
  task,
  customerId,
  method,
  editing,
  quiet = false,
  onSaved,
}: {
  task: Pick<CareTask, "id" | "kind" | "missed"> | undefined;
  customerId: string;
  method: Draft["method"];
  editing?: CareResult;
  /** Khách đang bật Không liên hệ. */
  quiet?: boolean;
  onSaved: (r: CareResultSaved) => void;
}) {
  const reload = useCareReload();
  const now = useNow();
  const start: Draft = {
    contact: editing?.contact,
    method: editing?.method ?? method,
    reasonId: editing?.reasonId ?? "",
    at: "",
    note: editing?.note ?? "",
  };
  const [draft, setDraft] = useState(start);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const write = useWriteAction((key, b: CareResultRequest) =>
    editing === undefined ? recordCareResult(key, b) : editCareResult(key, { ...b, id: editing.id }),
  );
  const send = async () => {
    const { contact } = draft;
    if (contact === undefined) return;
    const r = await write.run(resultInput({ ...draft, contact }, { taskId: task?.id, customerId }));
    setAsking(false);
    // Lỗi cũng tải lại: có thể người khác vừa làm xong việc này.
    void reload();
    if (r.ok) onSaved(r.data);
  };
  return {
    task,
    quiet,
    draft,
    errors: tried ? draftErrors(draft, now) : {},
    dirty: draft.contact !== start.contact || draft.note !== start.note || draft.reasonId !== start.reasonId,
    busy: write.pending,
    error: write.error,
    message: write.message,
    asking,
    set: (patch: Partial<Draft>) => {
      setDraft((d) => ({ ...d, ...patch }));
      write.reset();
    },
    cancelAsk: () => {
      setAsking(false);
    },
    send,
    /** Bấm Lưu: Không muốn liên hệ thì hỏi lại một lần. */
    save: () => {
      setTried(true);
      if (Object.keys(draftErrors(draft, Date.now())).length > 0) return;
      if (draft.contact === "declined") setAsking(true);
      else void send();
    },
  };
}
export type ResultState = ReturnType<typeof useResult>;

export function ResultFields({ s }: { s: ResultState }) {
  const list = useCareReasons();
  const today = toKey(new Date(useNow()));
  const { draft: d, errors, busy } = s;
  // Mục đã tắt vẫn hiện khi kết quả đang sửa dùng nó.
  const reasons = (list.data?.items ?? []).filter((r) => r.active || r.id === d.reasonId);
  const next = afterSave(
    d.contact,
    reasons.find((r) => r.id === d.reasonId),
    s.task,
    s.quiet,
  );
  return (
    <div className="flex flex-col gap-4">
      <Field className="gap-1.5">
        <FieldLabel>Liên hệ bằng</FieldLabel>
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={2}
          aria-label="Liên hệ bằng"
          className="grid w-full grid-cols-3"
          disabled={busy}
          value={d.method}
          onValueChange={(v) => {
            const m = METHODS.find((x) => x === v);
            if (m !== undefined) s.set({ method: m });
          }}
        >
          {METHODS.map((m) => (
            <ToggleGroupItem key={m} value={m} className={`${CHOICE} justify-center px-1.5 text-center`}>
              {METHOD_TEXT[m]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Field className="gap-1.5" data-invalid={errors.contact !== undefined}>
        <FieldLabel>Kết quả *</FieldLabel>
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={2}
          aria-label="Kết quả"
          className="grid w-full grid-cols-2"
          disabled={busy}
          value={d.contact ?? ""}
          onValueChange={(v) => {
            const c = CONTACTS.find((x) => x === v);
            if (c !== undefined) s.set({ contact: c });
          }}
        >
          {CONTACTS.map((c) => (
            <ToggleGroupItem key={c} value={c} className={CHOICE}>
              {contactText(c, d.method)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {errors.contact !== undefined && <FieldError>{errors.contact}</FieldError>}
      </Field>
      {d.contact === "reached" && (
        <Field className="gap-1.5" data-invalid={errors.reason !== undefined}>
          <FieldLabel>Khách nói gì *</FieldLabel>
          {list.isError ? (
            <FieldError>
              Chưa tải được danh sách phản hồi.{" "}
              <Button variant="link" className="h-auto p-0" onClick={() => void list.refetch()}>
                Thử lại
              </Button>
            </FieldError>
          ) : (
            <ToggleGroup
              type="single"
              variant="outline"
              spacing={2}
              aria-label="Khách nói gì"
              className="grid w-full grid-cols-2"
              disabled={busy}
              value={d.reasonId}
              onValueChange={(v) => {
                if (v !== "") s.set({ reasonId: v });
              }}
            >
              {reasons.map((r) => (
                <ToggleGroupItem key={r.id} value={r.id} className={CHOICE}>
                  {r.name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
          {errors.reason !== undefined && <FieldError>{errors.reason}</FieldError>}
        </Field>
      )}
      {d.contact === "callback" && (
        <Field className="gap-1.5" data-invalid={errors.at !== undefined}>
          <FieldLabel htmlFor="cs-hen">Hẹn lại lúc *</FieldLabel>
          <DateTimeField
            id="cs-hen"
            label="Hẹn lại lúc"
            min={today}
            disabled={busy}
            invalid={errors.at !== undefined}
            onChange={(at) => {
              s.set({ at });
            }}
          />
          {errors.at !== undefined && <FieldError>{errors.at}</FieldError>}
        </Field>
      )}
      {next !== "" && (
        <p aria-live="polite" className="rounded-lg bg-muted px-3 py-2 text-small text-foreground-mid">
          Lưu xong: {next}
        </p>
      )}
      <Field className="gap-1.5">
        <FieldLabel htmlFor="cs-note">Ghi chú</FieldLabel>
        <Textarea
          id="cs-note"
          maxLength={1000}
          placeholder="VD: Vai hơi chật, khách muốn lên một size"
          disabled={busy}
          value={d.note}
          onChange={(e) => {
            s.set({ note: e.target.value });
          }}
        />
      </Field>
    </div>
  );
}

/** Popup chỉ có phần ghi kết quả: ghi từ hồ sơ khách, sửa kết quả. */
export function ResultForm({
  s,
  title,
  name,
  others,
  onClose,
}: {
  s: ResultState;
  title: string;
  name: string;
  others: number;
  onClose: () => void;
}) {
  return (
    <Popup icon={Headset} title={title} text={name} busy={s.busy} dirty={s.dirty} onClose={onClose}>
      <PopupBody>
        <ResultFields s={s} />
        {s.message !== null && <PopupError>{s.message}</PopupError>}
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={s.busy} onCancel={onClose} onConfirm={s.save} />
      <DeclineAsk s={s} name={name} others={others} />
    </Popup>
  );
}

/** Hỏi lại trước khi bật Không liên hệ. */
export function DeclineAsk({ s, name, others }: { s: ResultState; name: string; others: number }) {
  if (!s.asking) return null;
  return (
    <Popup
      icon={UserX}
      tone="warning"
      title="Không liên hệ khách này nữa?"
      text={name}
      busy={s.busy}
      onClose={s.cancelAsk}
    >
      <PopupBody>
        <p>
          CRM bật Không liên hệ và Không nhận quảng cáo cho khách
          {others > 0 && `, đóng ${String(others)} việc khác đang mở`}. Đơn mới giao cũng không sinh việc gọi, nhắn.
        </p>
        <p className="text-foreground-mid">Tắt lại được ở tab Lịch sử chăm sóc trong hồ sơ khách.</p>
      </PopupBody>
      <PopupFooter
        confirm="Không liên hệ nữa"
        busy={s.busy}
        focusCancel
        onCancel={s.cancelAsk}
        onConfirm={() => void s.send()}
      />
    </Popup>
  );
}
