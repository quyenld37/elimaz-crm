// Ô chọn của bộ lọc báo cáo. Giá trị "" là lựa chọn đầu tiên (mặc định), không ghi lên đường link.
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const FIRST = "-";

export function FilterSelect({
  label,
  value,
  options,
  onChange,
  className = "w-48",
}: {
  label: string;
  value: string;
  /** [giá trị, chữ]; giá trị "" đứng đầu. */
  options: readonly (readonly [string, string])[];
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <Select
      value={value === "" ? FIRST : value}
      onValueChange={(v) => {
        onChange(v === FIRST ? "" : v);
      }}
    >
      <SelectTrigger className={`h-9 max-w-full ${className}`} aria-label={label}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {options.map(([id, text]) => (
          <SelectItem key={id} value={id === "" ? FIRST : id}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
