// Ô lọc theo một trường của bộ lọc ở màn Thuộc tính, Thương hiệu.
import { cn } from "cn";
import { Input } from "@/components/ui/input";
import { INPUT } from "../../shared/khung";

interface Props<K extends string> {
  field: K;
  filter: Readonly<Record<K, string>>;
  onFilter: (change: Partial<Record<K, string>>) => void;
  label: string;
  className: string;
}

export function FilterInput<K extends string>({ field, filter, onFilter, label, className }: Props<K>) {
  return (
    <Input
      aria-label={label}
      placeholder={label}
      className={cn(INPUT, "min-w-0 flex-1", className)}
      value={filter[field]}
      onChange={(e) => {
        const change: Partial<Record<K, string>> = {};
        change[field] = e.target.value;
        onFilter(change);
      }}
    />
  );
}
