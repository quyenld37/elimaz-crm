// Mảnh của form trong khung to: ô có nhãn kèm lỗi hoặc gợi ý, và chân form có câu báo lỗi với nút Hủy, Lưu.
import type { ReactNode } from "react";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";

export function Labeled({
  id,
  label,
  error,
  hint,
  className,
  children,
}: {
  id?: string;
  label: string;
  error: string | undefined;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Field className={cn("gap-1.5", className)} data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {error !== undefined ? (
        <FieldError>{error}</FieldError>
      ) : (
        hint !== undefined && <FieldDescription className="text-xs">{hint}</FieldDescription>
      )}
    </Field>
  );
}

export function FormFooter({
  failed,
  action,
  busy,
  disabled = false,
  extra,
  onCancel,
  onSave,
}: {
  failed: string | null;
  action?: ReactNode;
  busy: boolean;
  disabled?: boolean;
  extra?: ReactNode;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <footer className="shrink-0 border-t bg-background px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:px-6">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-3">
        {failed !== null && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg"
          >
            {failed}
            {action}
          </div>
        )}
        <div className="flex items-center justify-end gap-3 max-md:flex-col max-md:items-stretch">
          {extra}
          <div className="flex gap-2 max-md:[&>*]:flex-1">
            <Button variant="outline" size="lg" className="h-11 px-4" disabled={busy} onClick={onCancel}>
              Hủy
            </Button>
            <Button size="lg" className="h-11 px-6 md:min-w-32" disabled={busy || disabled} onClick={onSave}>
              {busy ? <Spinner /> : <Save />} Lưu
            </Button>
          </div>
        </div>
      </div>
    </footer>
  );
}
