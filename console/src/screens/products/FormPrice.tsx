// Khối "Giá": hai ô đặt giá cho mọi dòng màu, size. Người thiếu quyền xem giá không thấy Giá nhập.
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { INPUT, LockedItems, MoneyInput, Section } from "../../shared/khung";

export function FormPrice({
  canCost,
  costPrice,
  price,
  onChange,
  onDone,
}: {
  canCost: boolean;
  costPrice: string;
  price: string;
  onChange: (key: "costPrice" | "price", v: string) => void;
  onDone: (key: "costPrice" | "price") => void;
}) {
  const fields = [
    ...(canCost ? [{ key: "costPrice" as const, label: "Giá nhập", value: costPrice }] : []),
    { key: "price" as const, label: "Giá bán lẻ", value: price },
  ];
  return (
    <Section title="Giá" className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => (
          <Field key={f.key} className="gap-1.5">
            <FieldLabel htmlFor={`sp-${f.key}`}>{f.label}</FieldLabel>
            <MoneyInput
              id={`sp-${f.key}`}
              label={`${f.label} cho mọi dòng`}
              placeholder="VD: 150.000"
              className={INPUT}
              disabled={false}
              value={f.value}
              onChange={(v) => {
                onChange(f.key, v);
              }}
              onDone={() => {
                onDone(f.key);
              }}
            />
          </Field>
        ))}
      </div>
      <FieldDescription className="text-xs">
        Đặt giá cho mọi dòng màu, size; dòng nào khác giá thì sửa trong bảng.
      </FieldDescription>
      <LockedItems items={["Giá bán sỉ", "VAT", "Giá đã gồm VAT", "Danh mục ngành nghề", "Thuế", "Giảm VAT"]} />
    </Section>
  );
}
