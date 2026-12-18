// Ô tích, chọn một, công tắc, nút chọn đoạn (Task 567, mockup mục 2). Công tắc chỉ cho việc có hiệu lực ngay (`busy`
// khóa trong lúc đang lưu); việc cần bấm Lưu dùng ô tích.
import { Label } from "@/components/ui/label";
import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Checkbox as ShadCheckbox } from "@/components/ui/checkbox";
import { RadioGroup as ShadRadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch as ShadSwitch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FLD, LBL } from "./fieldStyles";
import { cn } from "./cn";

// Ô tích, chọn một, công tắc = Checkbox, RadioGroup, Switch của shadcn/ui (Task 704); chữ bấm được cả dòng.
const ROW =
  "ui-ck-row relative flex font-normal leading-[1.4] select-auto min-h-tap cursor-pointer items-start gap-2 text-sm has-disabled:cursor-not-allowed has-disabled:text-muted-foreground";
const MARK = "mt-0.5 size-4.5 border-[1.5px] border-edge bg-paper disabled:opacity-100";
// "Chọn một phần": nền chàm và gạch ngang thay dấu ✓ (Checkbox gốc của shadcn luôn vẽ ✓, nền trắng).
const MIXED =
  "data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground data-[state=indeterminate]:[&_svg]:hidden data-[state=indeterminate]:before:h-0.5 data-[state=indeterminate]:before:w-2 data-[state=indeterminate]:before:rounded-full data-[state=indeterminate]:before:bg-current data-[state=indeterminate]:before:content-['']";

export interface CheckboxProps {
  /** Chữ của ô; JSX được khi dòng có thêm chip, mã (vd dòng quyền). */
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Chọn một phần (ô tích "chọn tất cả" khi mới chọn vài dòng). */
  indeterminate?: boolean;
  description?: ReactNode;
  disabled?: boolean;
}

export function Checkbox({ label, checked, onChange, indeterminate = false, description, disabled }: CheckboxProps) {
  const id = useId();
  const descId = `${id}-d`;
  return (
    <div className="ui-ck">
      <Label className={ROW} htmlFor={id}>
        <ShadCheckbox
          id={id}
          className={cn("ui-box rounded-2xs", MARK, MIXED, (checked || indeterminate) && "ui-box-on")}
          checked={indeterminate && !checked ? "indeterminate" : checked}
          disabled={disabled}
          aria-describedby={description !== undefined ? descId : undefined}
          onCheckedChange={(v) => {
            onChange(v === true);
          }}
        />
        <span>{label}</span>
      </Label>
      {description !== undefined && (
        <div className="ui-hint ui-ck-desc ml-6.5 text-small text-muted-foreground" id={descId}>
          {description}
        </div>
      )}
    </div>
  );
}

export interface ChoiceOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface RadioGroupProps {
  legend: string;
  /** Ẩn chữ tiêu đề nhóm trên màn (vẫn đọc được bằng trình đọc màn hình). */
  hideLegend?: boolean;
  value: string;
  onChange: (value: string) => void;
  /** Nhãn mục được là JSX (vd chip màu của nhãn khách). */
  options: { value: string; label: ReactNode; disabled?: boolean }[];
  disabled?: boolean;
  /** Mở hộp thì con trỏ vào mục đầu (`data-autofocus` của ui/Dialog). */
  autoFocusFirst?: boolean;
}

/** Chọn một trong vài mục luôn thấy hết; ↑↓←→ chuyển và chọn (Radix RadioGroup). */
export function RadioGroup({
  legend,
  hideLegend = false,
  value,
  onChange,
  options,
  disabled,
  autoFocusFirst = false,
}: RadioGroupProps) {
  const name = useId();
  const legendId = `${name}-lg`;
  return (
    <div className={FLD}>
      <div className={cn(LBL, hideLegend && "sr-only")} id={legendId}>
        {legend}
      </div>
      <ShadRadioGroup
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        aria-labelledby={legendId}
        className="gap-0"
      >
        {options.map((o, i) => (
          <Label className={ROW} key={o.value} htmlFor={`${name}-${o.value}`}>
            <RadioGroupItem
              {...(autoFocusFirst && i === 0 ? { "data-autofocus": true } : {})}
              id={`${name}-${o.value}`}
              value={o.value}
              disabled={o.disabled}
              className={cn("ui-rd", MARK, value === o.value && "ui-rd-on")}
            />
            <span>{o.label}</span>
          </Label>
        ))}
      </ShadRadioGroup>
    </div>
  );
}

export interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Đang lưu thay đổi: khóa bấm tiếp. */
  busy?: boolean;
  disabled?: boolean;
  /** Tên đọc màn hình khi chữ hiện ngắn hơn ý (vd chữ "Bật" của banner 2 → "Bật banner 2"). */
  ariaLabel?: string;
}

export function Switch({ label, checked, onChange, busy = false, disabled = false, ariaLabel }: SwitchProps) {
  const id = useId();
  return (
    <Label
      htmlFor={id}
      className="ui-swrow inline-flex font-normal select-auto min-h-tap cursor-pointer items-center gap-2.5 text-left font-body text-sm leading-[1.3] text-ink has-disabled:cursor-not-allowed has-disabled:text-muted-foreground"
    >
      <ShadSwitch
        id={id}
        // Cỡ, màu theo mockup ux-ctv (m-sw: 36×20, tắt nền xám đậm); bản gốc 32×18, tắt màu viền ô.
        className={cn(
          "ui-sw data-[size=default]:h-5 data-[size=default]:w-9 data-unchecked:bg-surface-strong",
          checked && "ui-sw-on",
        )}
        checked={checked}
        aria-label={ariaLabel}
        aria-busy={busy ? true : undefined}
        disabled={disabled || busy}
        onCheckedChange={onChange}
      />
      <span>{label}</span>
    </Label>
  );
}

export interface SegmentedProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ChoiceOption[];
  /** `soft`: đoạn đang chọn nền surface-strong, chữ ink (nhóm phụ); mặc định nền đen. Một màn chỉ nên có một nhóm nền đen. */
  tone?: "default" | "soft";
}

/**
 * Nút chọn đoạn (Ngày | Nhân viên | Kênh) = ToggleGroup của shadcn/ui một lựa chọn (Task 704): một đoạn luôn được chọn
 * (bấm lại đoạn đang chọn không bỏ chọn); ←→ chuyển và chọn luôn như nhóm radio; Tab chỉ dừng ở đoạn đang chọn.
 * Kiểu theo mockup ux-1612 (m-seg, chốt 16/12): một viền ngoài màu viền ô, vạch nhạt giữa các đoạn; đoạn đang chọn nền
 * chàm nhạt, chữ chàm đậm, không viền trong (ca 2: hết viền đôi).
 */
export function Segmented({ label, value, onChange, options, tone = "default" }: SegmentedProps) {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const enabled = options.filter((o) => o.disabled !== true);
  const current = enabled.some((o) => o.value === value) ? value : enabled[0]?.value;
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, from: string) => {
    const dir =
      e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (dir === 0 || enabled.length === 0) return;
    e.preventDefault();
    const i = enabled.findIndex((o) => o.value === from);
    const next = enabled[(i + dir + enabled.length) % enabled.length];
    if (next === undefined) return;
    onChange(next.value);
    refs.current.get(next.value)?.focus();
  };
  return (
    <ToggleGroup
      type="single"
      spacing={0}
      rovingFocus={false}
      value={value}
      onValueChange={(v) => {
        if (v !== "") onChange(v);
      }}
      className={cn(
        "ui-seg max-w-full overflow-hidden rounded-lg border border-input",
        tone === "soft" && "ui-seg-soft",
      )}
      role="radiogroup"
      aria-label={label}
    >
      {options.map((o) => (
        <ToggleGroupItem
          key={o.value}
          value={o.value}
          role="radio"
          aria-checked={value === o.value}
          aria-pressed={undefined}
          tabIndex={current === o.value ? 0 : -1}
          disabled={o.disabled}
          ref={(el) => {
            if (el === null) refs.current.delete(o.value);
            else refs.current.set(o.value, el);
          }}
          onKeyDown={(e) => {
            onKey(e, o.value);
          }}
          className={cn(
            "ui-seg-b h-auto min-h-tap min-w-0 shrink truncate rounded-none border-0 border-l border-rule bg-paper px-2 font-body text-sm font-normal text-ink first:border-l-0 hover:bg-accent md:px-3",
            "focus-visible:relative focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
            "disabled:cursor-not-allowed disabled:text-muted-foreground disabled:opacity-100",
            "data-[state=on]:font-semibold",
            value === o.value && "ui-seg-on",
            tone === "soft" || o.disabled === true
              ? "data-[state=on]:bg-surface-strong data-[state=on]:text-ink"
              : "data-[state=on]:bg-primary-soft data-[state=on]:text-primary-deep",
          )}
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
