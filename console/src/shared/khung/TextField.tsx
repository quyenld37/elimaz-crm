// Ô chữ có nhãn, câu chỉ dẫn và lỗi dưới ô, dùng ở các form thêm, sửa.
import type { ComponentProps } from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { INPUT } from "./MoneyInput";

export function TextField({
  id,
  label,
  help,
  error,
  ...input
}: { id: string; label: string; help?: string; error?: string | undefined } & ComponentProps<typeof Input>) {
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} autoComplete="off" className={INPUT} aria-invalid={error !== undefined} {...input} />
      {help !== undefined && <FieldDescription>{help}</FieldDescription>}
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}
