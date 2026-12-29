// Ô chọn ngày bằng lịch shadcn, không dùng ô ngày của trình duyệt. Giá trị là chuỗi 2026-12-25; "" là chưa chọn.
import { useState } from "react";
import { CalendarDays, X } from "lucide-react";
import { vi } from "react-day-picker/locale";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "cn";

const two = (n: number) => String(n).padStart(2, "0");
/** Lịch dùng ngày theo máy đang mở; chỉ lấy năm, tháng, ngày nên không lệch múi giờ. */
export const toKey = (d: Date) => `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
function toDate(key: string): Date | undefined {
  const [y, m, d] = key.split("-").map(Number);
  return y === undefined || m === undefined || d === undefined || key === "" ? undefined : new Date(y, m - 1, d);
}
export const dayText = (key: string) => key.split("-").reverse().join("/");

export function DateField({
  id,
  label,
  placeholder = "Chọn ngày",
  value,
  min = "",
  max = "",
  disabled = false,
  invalid = false,
  clearable = false,
  className,
  onChange,
}: {
  id?: string;
  label: string;
  placeholder?: string;
  value: string;
  /** Không chọn được ngày trước ngày này. */
  min?: string;
  /** Không chọn được ngày sau ngày này. */
  max?: string;
  disabled?: boolean;
  invalid?: boolean;
  clearable?: boolean;
  className?: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const picked = toDate(value);
  const from = toDate(min);
  const to = toDate(max);
  const outside = [from === undefined ? [] : { before: from }, to === undefined ? [] : { after: to }].flat();
  return (
    <div className={cn("relative", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            variant="outline"
            aria-label={`${label}: ${value === "" ? "chưa chọn" : dayText(value)}`}
            aria-invalid={invalid}
            disabled={disabled}
            className={cn(
              "h-9 w-full justify-between border-input px-2.5 font-normal tabular-nums max-md:h-11",
              value === "" && "text-muted-foreground",
              clearable && value !== "" && "border-primary",
            )}
          >
            {value === "" ? placeholder : dayText(value)}
            {!(clearable && value !== "") && <CalendarDays className="text-muted-foreground" />}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-1">
          <Calendar
            mode="single"
            locale={vi}
            className="[--cell-size:--spacing(8)] max-md:[--cell-size:--spacing(10)]"
            selected={picked}
            defaultMonth={picked ?? from ?? new Date()}
            disabled={outside}
            onSelect={(d) => {
              // Bấm lại đúng ngày đang chọn: lịch trả undefined, ngày giữ nguyên và lịch vẫn đóng.
              if (d !== undefined) onChange(toKey(d));
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {clearable && value !== "" && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="absolute top-1/2 right-1.5 -translate-y-1/2"
          aria-label={`Bỏ lọc ${label}`}
          onClick={() => {
            onChange("");
          }}
        >
          <X />
        </Button>
      )}
    </div>
  );
}
