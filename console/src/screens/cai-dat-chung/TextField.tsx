import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { INPUT } from "../../shared/khung";

export function TextField({
  id,
  label,
  value,
  error,
  placeholder,
  maxLength,
  disabled,
  className,
  inputMode,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  error: string | undefined;
  placeholder: string;
  maxLength: number;
  disabled: boolean;
  className?: string;
  inputMode?: "tel";
  onChange: (v: string) => void;
}) {
  return (
    <Field className={className === undefined ? "gap-1.5" : `gap-1.5 ${className}`} data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        className={INPUT}
        autoComplete="off"
        inputMode={inputMode}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={disabled}
        aria-invalid={error !== undefined}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}
