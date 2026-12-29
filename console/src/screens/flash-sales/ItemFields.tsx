// Bốn ô của một món flash: giá, số suất, mỗi khách tối đa, giữ hàng mấy phút.
import { Input } from "@/components/ui/input";
import { INPUT, Labeled, MoneyInput } from "../../shared/khung";
import type { ItemDraft, ItemErrors } from "./flashRules";

const NUMBERS: readonly { key: "quantity" | "limit" | "hold"; label: string; hint: string; max: number }[] = [
  { key: "quantity", label: "Số suất *", hint: "Mỗi màu, size", max: 5 },
  { key: "limit", label: "Mỗi khách tối đa *", hint: "Từ 1 đến 10", max: 2 },
  { key: "hold", label: "Giữ hàng mấy phút *", hint: "Khi khách đang đặt", max: 2 },
];

export function ItemFields({
  d,
  errors,
  disabled,
  onChange,
}: {
  d: ItemDraft;
  errors: ItemErrors;
  disabled: boolean;
  onChange: (patch: Partial<ItemDraft>) => void;
}) {
  return (
    <div className="grid grid-cols-2 items-start gap-4 sm:grid-cols-4">
      <Labeled id="fs-price" label="Giá flash *" error={errors.price}>
        <MoneyInput
          id="fs-price"
          label="Giá flash"
          placeholder="99.000"
          value={d.price}
          disabled={disabled}
          invalid={errors.price !== undefined}
          onChange={(price) => {
            onChange({ price });
          }}
        />
      </Labeled>
      {NUMBERS.map((f) => (
        <Labeled key={f.key} id={`fs-${f.key}`} label={f.label} error={errors[f.key]} hint={f.hint}>
          <Input
            id={`fs-${f.key}`}
            className={`${INPUT} text-right tabular-nums`}
            inputMode="numeric"
            autoComplete="off"
            maxLength={f.max}
            disabled={disabled}
            aria-invalid={errors[f.key] !== undefined}
            value={d[f.key]}
            onChange={(e) => {
              onChange({ [f.key]: e.target.value });
            }}
          />
        </Labeled>
      ))}
    </div>
  );
}
