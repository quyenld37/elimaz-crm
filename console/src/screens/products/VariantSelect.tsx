import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { EditProduct } from "./pendingApi";

const ALL = "all";

export const variantLabel = (v: { color: string; size: string }) =>
  [v.color, v.size].filter((x) => x !== "").join(" · ");

/** Lọc theo một sản phẩm con (một màu, size) hay cả sản phẩm. */
export function VariantSelect({
  variants,
  value,
  onChange,
}: {
  variants: EditProduct["variants"];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <Select
      value={variants.some((v) => v.id === value) ? value : ALL}
      onValueChange={(v) => {
        onChange(v === ALL ? "" : v);
      }}
    >
      <SelectTrigger aria-label="Màu, size" className="w-full bg-card md:w-72">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>Cả sản phẩm</SelectItem>
        {variants.map((v) => (
          <SelectItem key={v.id} value={v.id}>
            {variantLabel(v)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
