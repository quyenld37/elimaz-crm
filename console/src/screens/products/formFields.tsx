// Ô chữ có nhãn và dòng lỗi, dùng chung giữa các khối của form sản phẩm.
import { useId, type ComponentProps, type ReactNode } from "react";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import { INPUT } from "../../shared/khung";

export function TextField({
  label,
  required = false,
  error,
  className,
  onValue,
  ...input
}: Omit<ComponentProps<typeof Input>, "onChange" | "id"> & {
  label: string;
  required?: boolean;
  error?: string | undefined;
  onValue: (v: string) => void;
}) {
  const id = useId();
  return (
    <Field className={cn("gap-1.5", className)} data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>
        {label}
        {required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <Input
        {...input}
        id={id}
        className={INPUT}
        aria-invalid={error !== undefined}
        onChange={(e) => {
          onValue(e.target.value);
        }}
      />
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

/** Khóa cả cụm ô khi thiếu quyền ghi chúng; `contents` nên bố cục giữ nguyên. */
export function Gate({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <fieldset disabled={!on} className="contents">
      {children}
    </fieldset>
  );
}
