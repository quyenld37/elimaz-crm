// Khuôn popup Ghi kết quả của sự cố giao hàng: một câu hỏi, mỗi kết quả một ô bấm được, chọn ô nào hiện chuyện xảy ra
// của ô đó, một nút xác nhận.
import { useState, type ReactNode } from "react";
import { Check, type LucideIcon } from "lucide-react";
import { Field, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { Popup, PopupBody, PopupError, PopupFooter, type PopupTone } from "../../shared/khung";

export interface ResultOption<K extends string> {
  key: K;
  text: string;
  help: string;
  /** Chuyện xảy ra sau khi ghi. */
  after: readonly ReactNode[];
  confirm: string;
  danger?: boolean;
}

export const NOTE_MAX = 500;

export function NoteField({
  id,
  label,
  optional = false,
  placeholder,
  value,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  optional?: boolean;
  placeholder: string;
  value: string;
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <Field className="gap-2">
      <FieldLabel htmlFor={id}>
        {label}
        {optional && <span className="font-normal text-foreground-mid">(không bắt buộc)</span>}
      </FieldLabel>
      <Textarea
        id={id}
        rows={2}
        maxLength={NOTE_MAX}
        placeholder={placeholder}
        disabled={disabled}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
    </Field>
  );
}

export function ResultDialog<K extends string>({
  icon,
  tone,
  title,
  text,
  question,
  options,
  notePlaceholder,
  extra,
  blocked,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  icon: LucideIcon;
  tone: PopupTone;
  title: string;
  text: string;
  question: string;
  options: readonly ResultOption<K>[];
  notePlaceholder: string;
  /** Ô nhập thêm của kết quả đang chọn (mã vận đơn). */
  extra?: (picked: K) => ReactNode;
  /** Kết quả đang chọn còn thiếu ô bắt buộc. */
  blocked?: (picked: K) => boolean;
  busy: boolean;
  error: string | null;
  onConfirm: (picked: K, note: string) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<K>();
  const [note, setNote] = useState("");
  const option = options.find((o) => o.key === picked);
  return (
    <Popup icon={icon} tone={tone} title={title} text={text} busy={busy} dirty={note !== ""} onClose={onClose}>
      <PopupBody>
        <div className="flex flex-col gap-2">
          <span id="ket-qua" className="text-sm font-medium">
            {question}
          </span>
          <RadioGroup
            aria-labelledby="ket-qua"
            className="grid gap-2 sm:grid-cols-2"
            value={picked ?? ""}
            disabled={busy}
            onValueChange={(v) => {
              setPicked(options.find((o) => o.key === v)?.key);
            }}
          >
            {options.map((o) => (
              <Label
                key={o.key}
                className={cn(
                  "cursor-pointer items-start gap-2.5 rounded-lg border p-3 font-normal hover:bg-muted",
                  o.key === picked && "border-primary bg-primary-soft hover:bg-primary-soft",
                )}
              >
                <RadioGroupItem value={o.key} className="mt-0.5" />
                <span className="flex flex-col gap-0.5">
                  <span className="font-semibold">{o.text}</span>
                  <span className="text-small text-foreground-mid">{o.help}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </div>
        {picked !== undefined && extra?.(picked)}
        {option !== undefined && (
          <div className="flex flex-col gap-1.5 rounded-lg bg-muted px-3 py-2.5 text-small">
            <span className="font-semibold">Sau khi ghi</span>
            <ul className="flex flex-col gap-1">
              {option.after.map((a, i) => (
                <li key={i} className="flex gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-foreground-mid" aria-hidden />
                  <span>{a}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <NoteField
          id="ket-qua-ghi-chu"
          label="Ghi chú"
          optional
          placeholder={notePlaceholder}
          value={note}
          disabled={busy}
          onChange={setNote}
        />
        {error !== null && <PopupError>{error}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm={option?.confirm ?? "Ghi kết quả"}
        danger={option?.danger === true}
        busy={busy}
        disabled={picked === undefined || blocked?.(picked) === true}
        onCancel={onClose}
        onConfirm={() => {
          if (picked !== undefined) onConfirm(picked, note.trim());
        }}
      />
    </Popup>
  );
}
