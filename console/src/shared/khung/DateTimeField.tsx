// Ô chọn ngày và giờ: lịch shadcn, ô Giờ, ô Phút (mỗi 5 phút). Giá trị là giờ của máy, chuỗi "2026-12-25T09:30";
// chưa đủ ngày và giờ thì "".
import { useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateField } from "./DateField";

const steps = (n: number, by: number) => Array.from({ length: n / by }, (_, i) => String(i * by).padStart(2, "0"));
const HOURS = steps(24, 1);
const MINUTES = steps(60, 5);

/** Ô Giờ, ô Phút. Phút đang lưu không chia hết cho 5 (23:59) vẫn có trong danh sách. */
export function TimeSelects({
  label,
  hour,
  minute,
  disabled = false,
  invalid = false,
  onChange,
}: {
  label: string;
  hour: string;
  minute: string;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (hour: string, minute: string) => void;
}) {
  const part = (name: string, value: string, options: readonly string[], pick: (x: string) => void) => (
    <Select value={value} disabled={disabled} onValueChange={pick}>
      <SelectTrigger
        aria-label={`${label}: ${name.toLowerCase()}`}
        aria-invalid={invalid}
        className="w-20 data-[size=default]:h-9 max-md:data-[size=default]:h-11"
      >
        <SelectValue placeholder={name} />
      </SelectTrigger>
      <SelectContent className="max-h-64">
        {options.map((o) => (
          <SelectItem key={o} value={o} className="tabular-nums max-md:py-2.5">
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  return (
    <>
      {part("Giờ", hour, HOURS, (h) => {
        onChange(h, minute);
      })}
      <span aria-hidden>:</span>
      {part("Phút", minute, MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort(), (m) => {
        onChange(hour, m);
      })}
    </>
  );
}

export function DateTimeField({
  id,
  label,
  min,
  max,
  disabled = false,
  invalid = false,
  onChange,
}: {
  id: string;
  label: string;
  /** Ngày sớm nhất, muộn nhất chọn được (2026-12-25). */
  min?: string;
  max?: string;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (v: string) => void;
}) {
  const [v, setV] = useState({ day: "", hour: "", minute: "00" });
  const set = (patch: Partial<typeof v>) => {
    const next = { ...v, ...patch };
    setV(next);
    onChange(next.day === "" || next.hour === "" ? "" : `${next.day}T${next.hour}:${next.minute}`);
  };
  return (
    <div className="flex items-center gap-2">
      <DateField
        id={id}
        label={label}
        className="min-w-0 flex-1"
        {...(min === undefined ? {} : { min })}
        {...(max === undefined ? {} : { max })}
        disabled={disabled}
        invalid={invalid}
        value={v.day}
        onChange={(day) => {
          set({ day });
        }}
      />
      <TimeSelects
        label={label}
        hour={v.hour}
        minute={v.minute}
        disabled={disabled}
        invalid={invalid}
        onChange={(hour, minute) => {
          set({ hour, minute });
        }}
      />
    </div>
  );
}
