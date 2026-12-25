// Ô chọn trên đầu khối và tham số của khối trên địa chỉ (mỗi khối một tên tham số riêng).
import { useSearchParams } from "react-router";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function BlockSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  className = "w-32",
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <Select
      value={value}
      onValueChange={(v) => {
        const next = options.find(([o]) => o === v);
        if (next !== undefined) onChange(next[0]);
      }}
    >
      <SelectTrigger aria-label={label} className={cn("data-[size=default]:h-9", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        {options.map(([v, text]) => (
          <SelectItem key={v} value={v}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Giá trị đang chọn của một khối; thiếu hay sai thì mặc định. */
export function useBlockParam<T extends string>(
  key: string,
  options: readonly (readonly [T, string])[],
  fallback: T,
): [T, (v: T) => void] {
  const [sp, setSp] = useSearchParams();
  const value = options.find(([o]) => o === sp.get(key))?.[0] ?? fallback;
  const set = (v: T) => {
    const next = new URLSearchParams(sp);
    next.set(key, v);
    setSp(next, { replace: true });
  };
  return [value, set];
}
