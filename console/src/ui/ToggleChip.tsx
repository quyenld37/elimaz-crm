// Chip lọc bật/tắt (hàng ô lọc nhanh của màn Đơn, nút "Khách chưa trả lời" của hộp chat): Toggle của shadcn/ui,
// dáng viền bo tròn, bật thì nền chàm nhạt.
import type { ReactNode } from "react";
import { Toggle } from "@/components/ui/toggle";
import { cn } from "./cn";

export function ToggleChip({
  pressed,
  onClick,
  disabled,
  className,
  label,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  label?: string;
  children: ReactNode;
}) {
  return (
    <Toggle
      variant="outline"
      size="sm"
      pressed={pressed}
      disabled={disabled}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "h-8 flex-none gap-1.5 rounded-full border-rule bg-paper px-3 text-[13px] text-ink data-[state=on]:border-primary data-[state=on]:bg-primary-soft data-[state=on]:font-semibold data-[state=on]:text-primary-deep",
        className,
      )}
    >
      {children}
    </Toggle>
  );
}
