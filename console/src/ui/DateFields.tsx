// Ô ngày và khoảng ngày giờ (Task 567, mockup mục 2). Giờ luôn là giờ Việt Nam (UTC+7), ghi rõ trên ô; giá trị cho máy
// chủ đổi sang ISO có +07:00 (`onIsoChange`), không phụ thuộc múi giờ của máy.
import { Button as ShadButton } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "./cn";
import { CTL, ERR, FLD, HINT, LBL, PRE, inpBox } from "./fieldStyles";
import { useState } from "react";
import { DateInput, DateTimeInput } from "./DateInput";
import { FieldBox, useBlurError, useField, useFieldIds } from "./Field";
import { rangePreset, vnLocalToIso, type RangePreset } from "./fieldFormat";

function dmy(iso: string): string {
  return iso.split("-").reverse().join("/");
}

export interface DateFieldProps {
  label: string;
  /** "YYYY-MM-DD"; "" là trống. */
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
  /** Báo màn cha khi ô có chữ gõ dở/sai (giá trị ra là ""), để màn khóa nút gửi thay vì coi như ô trống. */
  onInvalidChange?: (invalid: boolean) => void;
}

/** Thuộc tính chung của ô DateInput, DateTimeInput trong khung FieldBox (id, aria, chạm, giá trị, giới hạn). */
function ctlProps(p: DateFieldProps, f: ReturnType<typeof useField>, onInvalidChange: (invalid: boolean) => void) {
  return {
    id: f.id,
    className: CTL,
    value: p.value,
    min: p.min,
    max: p.max,
    disabled: p.disabled,
    onBlur: f.touch,
    onChange: p.onChange,
    onInvalidChange: (invalid: boolean) => {
      onInvalidChange(invalid);
      p.onInvalidChange?.(invalid);
    },
    ...f.aria,
  };
}

/** Ô ngày dd/mm/yyyy (gõ được, nút lịch); giá trị ra vẫn "YYYY-MM-DD". Không theo ngôn ngữ trình duyệt. */
export function DateField(p: DateFieldProps) {
  const [invalid, setInvalid] = useState(false);
  const f = useField(p, {
    empty: p.value === "" && !invalid,
    verb: "nhập",
    check: () => {
      if (invalid) return "Nhập ngày đúng dạng dd/mm/yyyy, ví dụ 29/11/2026.";
      if (p.max !== undefined && p.value > p.max) return `Chọn ngày không muộn hơn ${dmy(p.max)}.`;
      if (p.min !== undefined && p.value < p.min) return `Chọn ngày không sớm hơn ${dmy(p.min)}.`;
      return undefined;
    },
  });
  return (
    <FieldBox {...f.box}>
      <DateInput {...ctlProps(p, f, setInvalid)} />
    </FieldBox>
  );
}

/** `value` dạng "YYYY-MM-DDTHH:mm" giờ Việt Nam. */
export type DateTimeFieldProps = DateFieldProps;

const dmyHm = (v: string) => {
  const [d = "", t = ""] = v.split("T");
  return `${t} ${dmy(d)}`.trim();
};

/** Ô ngày giờ (Task 594, "Gọi lại lúc"): cùng khung, câu lỗi và nhãn * với DateField; giờ là giờ Việt Nam. */
export function DateTimeField(p: DateTimeFieldProps) {
  const [invalid, setInvalid] = useState(false);
  const f = useField(p, {
    empty: p.value === "" && !invalid,
    verb: "nhập",
    check: () => {
      if (invalid) return "Nhập đúng dạng dd/mm/yyyy và giờ HH:mm (24 giờ), ví dụ 29/11/2026 09:30.";
      if (p.max !== undefined && p.value > p.max) return `Chọn giờ không muộn hơn ${dmyHm(p.max)}.`;
      if (p.min !== undefined && p.value < p.min) return `Chọn giờ không sớm hơn ${dmyHm(p.min)}.`;
      return undefined;
    },
  });
  return (
    <FieldBox {...f.box}>
      <DateTimeInput {...ctlProps(p, f, setInvalid)} aria-label={p.label} />
    </FieldBox>
  );
}

export interface DateRangeValue {
  /** "YYYY-MM-DDTHH:mm" giờ Việt Nam; "" là trống. */
  from: string;
  to: string;
}

export interface DateRangeProps {
  label: string;
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  /** Cùng giá trị đó dạng ISO có +07:00 (đầu khoảng :00, cuối khoảng :59.999) để gửi máy chủ. */
  onIsoChange?: (range: { from?: string; to?: string }) => void;
  /** Đồng hồ (kiểm thử đưa giờ cố định). */
  now?: () => Date;
  disabled?: boolean;
  error?: string;
}

const PRESETS: { kind: RangePreset; label: string }[] = [
  { kind: "today", label: "Hôm nay" },
  { kind: "7d", label: "7 ngày" },
  { kind: "month", label: "Tháng này" },
];

export function DateRange({
  label,
  value,
  onChange,
  onIsoChange,
  now = () => new Date(),
  disabled,
  error: serverError,
}: DateRangeProps) {
  const { id, noteId } = useFieldIds();
  const { error, touch } = useBlurError({
    label,
    empty: value.from === "" || value.to === "",
    verb: "nhập",
    check: () => (value.to <= value.from ? "Thời điểm kết thúc phải sau thời điểm bắt đầu." : undefined),
    error: serverError,
  });
  const set = (next: DateRangeValue) => {
    onChange(next);
    onIsoChange?.({ from: vnLocalToIso(next.from), to: vnLocalToIso(next.to, true) });
  };
  const bad = error !== undefined;
  return (
    <div className={FLD} role="group" aria-labelledby={`${id}-lg`}>
      <div className={LBL} id={`${id}-lg`}>
        {label}
      </div>
      <div className="ui-range flex flex-wrap items-center gap-2">
        <div className={inpBox({ error: bad, disabled, extra: "flex-[1_1_200px]" })}>
          <Label htmlFor={`${id}-from`} className={cn(PRE, "font-normal")}>
            Từ
          </Label>
          <DateTimeInput
            id={`${id}-from`}
            aria-label="Từ"
            className={CTL}
            value={value.from}
            disabled={disabled}
            onBlur={touch}
            onChange={(from) => {
              set({ from, to: value.to });
            }}
          />
        </div>
        <span aria-hidden="true">→</span>
        <div className={inpBox({ error: bad, disabled, extra: "flex-[1_1_220px]" })}>
          <Label htmlFor={`${id}-to`} className={cn(PRE, "font-normal")}>
            Đến
          </Label>
          <DateTimeInput
            id={`${id}-to`}
            aria-label="Đến"
            className={CTL}
            value={value.to}
            disabled={disabled}
            onBlur={touch}
            onChange={(to) => {
              set({ from: value.from, to });
            }}
            aria-invalid={bad ? true : undefined}
            aria-describedby={noteId}
          />
        </div>
      </div>
      <div className="ui-range-presets flex flex-wrap gap-1.5">
        {PRESETS.map((pr) => (
          <ShadButton
            key={pr.kind}
            variant="outline"
            size="sm"
            className="ui-chip-btn h-auto min-h-tap rounded-full border-rule bg-paper px-3 font-body text-xs leading-none font-medium text-ink disabled:pointer-events-auto disabled:cursor-not-allowed disabled:text-muted-foreground disabled:opacity-100"
            disabled={disabled}
            onClick={() => {
              set(rangePreset(pr.kind, now()));
            }}
          >
            {pr.label}
          </ShadButton>
        ))}
      </div>
      {error !== undefined ? (
        <div className={ERR} id={noteId}>
          {error}
        </div>
      ) : (
        <div className={HINT} id={noteId}>
          Giờ Việt Nam (UTC+7).
        </div>
      )}
    </div>
  );
}
