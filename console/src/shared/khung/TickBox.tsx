// Ô tích thuần: bảng phân quyền có hàng nghìn ô, Checkbox của shadcn (Radix) dựng quá nặng. Cả vùng quanh ô bấm được.
import { cn } from "cn";

export function TickBox({
  label,
  checked,
  disabled = false,
  className,
  onChange,
}: {
  /** Tên cho trình đọc màn hình. */
  label: string;
  checked: boolean;
  disabled?: boolean;
  className?: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="grid size-full min-h-9 cursor-pointer place-items-center max-md:min-h-11">
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        className={cn("size-4 cursor-pointer accent-primary", className)}
        onChange={(e) => {
          onChange(e.target.checked);
        }}
      />
    </label>
  );
}
