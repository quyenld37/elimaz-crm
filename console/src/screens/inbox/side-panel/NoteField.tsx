// Ô ghi chú nhiều dòng trong hộp Nhắc việc và Ghi cuộc gọi.
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";

export function NoteField({
  id,
  label,
  max,
  placeholder,
  disabled,
  value,
  onChange,
}: {
  id: string;
  label: string;
  max: number;
  placeholder: string;
  disabled: boolean;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        maxLength={max}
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
