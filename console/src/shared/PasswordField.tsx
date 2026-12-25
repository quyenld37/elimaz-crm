// Ô mật khẩu có nhãn, lỗi dưới ô và nút hiện chữ (đăng nhập, đổi mật khẩu).
import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { INPUT } from "./khung";

export function PasswordField({
  id,
  label,
  error,
  ...input
}: { id: string; label: string; error?: string | undefined } & ComponentProps<typeof InputGroupInput>) {
  const [shown, setShown] = useState(false);
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup className={INPUT}>
        <InputGroupInput
          id={id}
          type={shown ? "text" : "password"}
          aria-invalid={error !== undefined}
          autoCapitalize="none"
          spellCheck={false}
          maxLength={128}
          {...input}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-sm"
            aria-label={shown ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
            aria-pressed={shown}
            onClick={() => {
              setShown((v) => !v);
            }}
          >
            {shown ? <EyeOff /> : <Eye />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}
