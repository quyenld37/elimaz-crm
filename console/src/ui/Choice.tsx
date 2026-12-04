// Ô tích, chọn một, công tắc, nút chọn đoạn (Task 567, mockup mục 2). Công tắc chỉ cho việc có hiệu lực ngay (`busy`
// khóa trong lúc đang lưu); việc cần bấm Lưu dùng ô tích.
import { useId, useRef, useEffect, type KeyboardEvent } from "react";

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Chọn một phần (ô tích "chọn tất cả" khi mới chọn vài dòng). */
  indeterminate?: boolean;
  description?: string;
  disabled?: boolean;
}

export function Checkbox({ label, checked, onChange, indeterminate = false, description, disabled }: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  const descId = useId();
  useEffect(() => {
    if (ref.current !== null) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <div className="ui-ck">
      <label className="ui-ck-row">
        <input
          ref={ref}
          type="checkbox"
          className="ui-ck-in"
          checked={checked}
          disabled={disabled}
          aria-describedby={description !== undefined ? descId : undefined}
          onChange={(e) => {
            onChange(e.target.checked);
          }}
        />
        <span
          className={`ui-box${checked ? " ui-box-on" : ""}${indeterminate ? " ui-box-mid" : ""}`}
          aria-hidden="true"
        />
        <span>{label}</span>
      </label>
      {description !== undefined && (
        <div className="ui-hint ui-ck-desc" id={descId}>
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
  value: string;
  onChange: (value: string) => void;
  options: ChoiceOption[];
  disabled?: boolean;
}

/** Chọn một trong vài mục luôn thấy hết. Mũi tên chuyển mục là của trình duyệt (cùng `name`). */
export function RadioGroup({ legend, value, onChange, options, disabled }: RadioGroupProps) {
  const name = useId();
  const legendId = `${name}-lg`;
  return (
    <div className="ui-fld" role="radiogroup" aria-labelledby={legendId}>
      <div className="ui-lbl" id={legendId}>
        {legend}
      </div>
      {options.map((o) => (
        <label className="ui-ck-row" key={o.value}>
          <input
            type="radio"
            className="ui-ck-in"
            name={name}
            value={o.value}
            checked={value === o.value}
            disabled={disabled === true || o.disabled === true}
            onChange={() => {
              onChange(o.value);
            }}
          />
          <span className={`ui-rd${value === o.value ? " ui-rd-on" : ""}`} aria-hidden="true" />
          <span>{o.label}</span>
        </label>
      ))}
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
}

export function Switch({ label, checked, onChange, busy = false, disabled = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      className="ui-swrow"
      aria-checked={checked}
      aria-busy={busy ? true : undefined}
      disabled={disabled || busy}
      onClick={() => {
        onChange(!checked);
      }}
    >
      <span className={`ui-sw${checked ? " ui-sw-on" : ""}`} aria-hidden="true" />
      <span>{label}</span>
    </button>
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

/** Nút chọn đoạn (Ngày | Nhân viên | Kênh): một đoạn luôn được chọn; ←→ chuyển, Tab chỉ dừng ở đoạn đang chọn. */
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
    <div className={tone === "soft" ? "ui-seg ui-seg-soft" : "ui-seg"} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          tabIndex={current === o.value ? 0 : -1}
          disabled={o.disabled}
          className={`ui-seg-b${value === o.value ? " ui-seg-on" : ""}`}
          ref={(el) => {
            if (el === null) refs.current.delete(o.value);
            else refs.current.set(o.value, el);
          }}
          onClick={() => {
            onChange(o.value);
          }}
          onKeyDown={(e) => {
            onKey(e, o.value);
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
