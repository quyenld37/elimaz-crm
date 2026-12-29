// Mức giảm: theo % hoặc số tiền. Dùng ở popup nhóm khách và popup Tặng mã.
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { INPUT, MoneyInput } from "../../../shared/khung";
import type { CareDiscount } from "../../../api";

export function DiscountField({
  id,
  label,
  kind,
  value,
  error,
  busy,
  onChange,
}: {
  id: string;
  label: string;
  kind: CareDiscount["kind"];
  value: string;
  error: string | undefined;
  busy: boolean;
  onChange: (kind: CareDiscount["kind"], value: string) => void;
}) {
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="grid grid-cols-[8rem_1fr] gap-2">
        <Select
          value={kind}
          disabled={busy}
          onValueChange={(v) => {
            onChange(v === "amount" ? "amount" : "percent", "");
          }}
        >
          <SelectTrigger
            aria-label="Kiểu giảm"
            className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="percent">Theo %</SelectItem>
            <SelectItem value="amount">Số tiền</SelectItem>
          </SelectContent>
        </Select>
        {kind === "amount" ? (
          <MoneyInput
            id={id}
            label={label}
            placeholder="VD: 50.000"
            disabled={busy}
            invalid={error !== undefined}
            value={value}
            onChange={(v) => {
              onChange(kind, v);
            }}
          />
        ) : (
          <InputGroup className={INPUT}>
            <InputGroupInput
              id={id}
              inputMode="numeric"
              placeholder="VD: 10"
              maxLength={2}
              className="text-right tabular-nums"
              disabled={busy}
              aria-invalid={error !== undefined}
              value={value}
              onChange={(e) => {
                onChange(kind, e.target.value.replace(/\D/gu, ""));
              }}
            />
            <InputGroupAddon align="inline-end">%</InputGroupAddon>
          </InputGroup>
        )}
      </div>
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}
