import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Product } from "../../api";
import { variantLabel } from "../../shared/moveLine";

const ALL = "all";

/** Lọc theo một sản phẩm con (một màu, size) hay cả sản phẩm. */
export function VariantSelect({
  variants,
  value,
  onChange,
}: {
  variants: Product["variants"];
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
