// Ô ngày luôn hiện dd/mm/yyyy, không theo ngôn ngữ trình duyệt (<input type="date"> hiện mm/dd/yyyy trên máy tiếng
// Anh). Ô chữ gõ được (bàn phím số, tự chèn dấu /), nút lịch mở lịch riêng (ui/Calendar, chủ shop 12/12). Giá trị ra/vào vẫn là
// "YYYY-MM-DD" như ô ngày gốc ("" là trống; chưa gõ đủ hoặc ngày không có thật cũng ra "").
import { useRef, useState } from "react";
import { Popover } from "radix-ui";
import { Calendar } from "./Calendar";
import { cn } from "./cn";

/** "2026-11-29" → "29/11/2026"; trống hoặc sai dạng → "". */
export function isoToDmy(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(iso);
  return m === null ? "" : `${m[3] ?? ""}/${m[2] ?? ""}/${m[1] ?? ""}`;
}

/** "29/11/2026" → "2026-11-29"; "" → ""; chưa đủ, sai dạng hoặc ngày không có thật (31/02) → null. */
export function dmyToIso(text: string): string | null {
  const t = text.trim();
  if (t === "") return "";
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/u.exec(t);
  if (m === null) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1000 || probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d)
    return null;
  return `${String(y)}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Tự chèn dấu "/" khi gõ số: "08032026" → "08/03/2026". Người dùng tự gõ "/" sau ngày hay tháng một chữ số thì thêm
 * số 0: "1/3/2026" → "01/03/2026"; gõ "/" ngay sau ngày hay tháng đủ thì giữ dấu "/" đó ("01/").
 */
export function maskDmy(raw: string): string {
  const segs = raw.replace(/[^\d/]/gu, "").split("/");
  const padded = segs.map((seg, i) => (i < 2 && i < segs.length - 1 && seg.length === 1 ? `0${seg}` : seg));
  const digits = padded.join("").slice(0, 8);
  const parts = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter((p) => p !== "");
  const out = parts.join("/");
  return raw.endsWith("/") && (digits.length === 2 || digits.length === 4) ? `${out}/` : out;
}

export interface DateInputProps {
  /** "YYYY-MM-DD"; "" là trống. */
  value: string;
  onChange: (value: string) => void;
  /** Báo ô đang có chữ gõ dở/sai (không thành ngày); false khi trống hoặc đúng. */
  onInvalidChange?: (invalid: boolean) => void;
  min?: string;
  max?: string;
  id?: string;
  /** Lớp của ô chữ ("ui-ctl" trong khung ui, "input num" ở màn cũ). */
  className?: string;
  disabled?: boolean;
  onBlur?: () => void;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-required"?: boolean;
}

export function DateInput({
  value,
  onChange,
  onInvalidChange,
  min,
  max,
  className,
  disabled,
  onBlur,
  ...rest
}: DateInputProps) {
  const [draft, setDraft] = useState(isoToDmy(value));
  // Giá trị đổi từ ngoài (nút lịch, đặt lại, nạp dữ liệu): chữ hiện theo giá trị; đang gõ dở thì giữ chữ đang gõ.
  const parsed = dmyToIso(draft);
  const text = (parsed ?? "") === value ? draft : isoToDmy(value);
  const invalid = parsed === null && text === draft;
  const edit = (next: string) => {
    setDraft(next);
    const iso = dmyToIso(next);
    onInvalidChange?.(iso === null);
    onChange(iso ?? "");
  };
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pick = (day: string) => {
    setDraft(isoToDmy(day));
    onInvalidChange?.(false);
    onChange(day);
    setOpen(false);
    btn.current?.focus();
  };
  return (
    // Lịch nổi bằng Radix Popover (ca 3 Task 704): nằm ở lớp trên cùng, không bị thân hộp thoại đang cuộn cắt mất,
    // không làm hộp thoại cuộn theo; hết chỗ phía dưới thì lật lên.
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <span className="ui-date relative flex min-w-0 flex-1 items-center">
          <input
            {...rest}
            id={rest.id ?? undefined}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="dd/mm/yyyy"
            maxLength={10}
            className={cn(className, "min-w-0 flex-1 pr-8")}
            value={text}
            disabled={disabled}
            aria-invalid={invalid ? true : rest["aria-invalid"]}
            onBlur={onBlur}
            onChange={(e) => {
              edit(maskDmy(e.target.value));
            }}
          />
          <Popover.Trigger asChild>
            <button
              type="button"
              className="ui-date-btn absolute top-1/2 right-0 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center border-0 bg-transparent text-muted-foreground enabled:hover:text-ink"
              ref={btn}
              aria-label="Mở lịch chọn ngày"
              aria-expanded={open}
              disabled={disabled}
            >
              <svg
                viewBox="0 0 16 16"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                aria-hidden="true"
              >
                <rect x="2" y="3" width="12" height="11" rx="2" />
                <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" />
              </svg>
            </button>
          </Popover.Trigger>
        </span>
      </Popover.Anchor>{" "}
      <Popover.Content
        side="bottom"
        align="start"
        sideOffset={4}
        collisionPadding={8}
        className="z-70"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
        }}
      >
        <Calendar
          value={value}
          min={min}
          max={max}
          onPick={pick}
          onClose={() => {
            setOpen(false);
            btn.current?.focus();
          }}
        />
      </Popover.Content>
    </Popover.Root>
  );
}

/** "09:30" → "09:30"; "9:5" hay giờ không có thật → null. */
export function validTime(text: string): boolean {
  const m = /^(\d{2}):(\d{2})$/u.exec(text);
  return m !== null && Number(m[1]) <= 23 && Number(m[2]) <= 59;
}

function maskTime(raw: string): string {
  const digits = raw.replace(/\D/gu, "").slice(0, 4);
  return digits.length <= 2 ? digits : `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

function splitLocal(v: string): { d: string; t: string } {
  const [d = "", t = ""] = v.split("T");
  return { d, t };
}

export interface DateTimeInputProps extends Omit<DateInputProps, "aria-label"> {
  /** "YYYY-MM-DDTHH:mm" giờ Việt Nam; "" là trống (chưa đủ ngày và giờ cũng ra ""). */
  "aria-label"?: string;
}

/** Ô ngày giờ: dd/mm/yyyy + HH:mm (24 giờ) luôn, không theo ngôn ngữ trình duyệt; giá trị "YYYY-MM-DDTHH:mm". */
export function DateTimeInput({ value, onChange, onInvalidChange, min, max, className, ...rest }: DateTimeInputProps) {
  const [parts, setParts] = useState(() => splitLocal(value));
  const badDate = useRef(false);
  const compose = (p: { d: string; t: string }) => (p.d !== "" && validTime(p.t) ? `${p.d}T${p.t}` : "");
  // Giá trị đổi từ ngoài thì hiện theo giá trị; đang nhập dở (chưa đủ ngày giờ) thì giữ phần đã nhập.
  const cur = compose(parts) === value ? parts : splitLocal(value);
  const badTime = cur.t !== "" && !validTime(cur.t);
  const report = (p: { d: string; t: string }, bd: boolean) => {
    setParts(p);
    onInvalidChange?.(bd || (p.t !== "" && !validTime(p.t)));
    const next = compose(p);
    if (next !== value) onChange(next);
  };
  const label = rest["aria-label"];
  return (
    <span className="ui-datetime flex min-w-0 flex-1 items-center gap-2 [&>.ui-date]:flex-[1_1_130px]">
      <DateInput
        {...rest}
        value={cur.d}
        min={min?.slice(0, 10)}
        max={max?.slice(0, 10)}
        className={className}
        onInvalidChange={(bd) => {
          badDate.current = bd;
        }}
        onChange={(d) => {
          report({ d, t: cur.t }, badDate.current);
        }}
      />
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="HH:mm"
        maxLength={5}
        className={cn(className, "ui-time w-14 min-w-0 flex-[0_0_56px] text-center")}
        value={cur.t}
        disabled={rest.disabled}
        aria-label={label === undefined ? "Giờ HH:mm" : `HH:mm của ${label}`}
        aria-invalid={badTime ? true : undefined}
        onBlur={rest.onBlur}
        onChange={(e) => {
          report({ d: cur.d, t: maskTime(e.target.value) }, badDate.current);
        }}
      />
    </span>
  );
}
