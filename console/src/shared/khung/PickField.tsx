// Ô chọn có nhãn (nhân viên, nguồn đơn): dùng ở form đơn và chi tiết đơn.
import { cn } from "cn";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function PickField({
  label,
  empty,
  value,
  options,
  disabled,
  onChange,
  className,
}: {
  label: string;
  empty: string;
  value: string;
  options: readonly { id: string; name: string }[];
  disabled: boolean;
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <Field className="gap-1.5">
      <FieldLabel>{label}</FieldLabel>
      <Select value={value} disabled={disabled} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className={cn("w-full data-[size=default]:h-9", className)}>
          <SelectValue placeholder={empty} />
        </SelectTrigger>
        <SelectContent>
          {options.map((x) => (
            <SelectItem key={x.id} value={x.id}>
              {x.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
