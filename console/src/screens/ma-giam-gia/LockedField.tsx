// Ô của Nhanh chưa làm: vẫn hiện đúng chỗ, chữ mờ, có ổ khóa.
import { Lock } from "lucide-react";
import { Field, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { INPUT } from "../../shared/khung";

export function LockedField({ label, text }: { label: string; text: string }) {
  return (
    <Field className="gap-1.5">
      <FieldLabel className="text-muted-foreground">{label}</FieldLabel>
      <InputGroup className={INPUT}>
        <InputGroupInput aria-label={`${label}, đang khóa`} disabled placeholder={text} />
        <InputGroupAddon align="inline-end">
          <Lock aria-hidden className="size-3.5" />
        </InputGroupAddon>
      </InputGroup>
    </Field>
  );
}
