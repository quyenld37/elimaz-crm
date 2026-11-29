// Ô ngày và khoảng ngày giờ (Task 567, mockup mục 2). Giờ luôn là giờ Việt Nam (UTC+7), ghi rõ trên ô; giá trị cho máy
// chủ đổi sang ISO có +07:00 (`onIsoChange`), không phụ thuộc múi giờ của máy.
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
}

interface NativeProps extends DateFieldProps {
  type: "date" | "datetime-local";
  /** Cách viết một giá trị giới hạn trong câu lỗi: ngày "29/11/2026", ngày giờ "09:30 29/11/2026". */
  show: (v: string) => string;
  noun: "ngày" | "giờ";
}

function NativeField(p: NativeProps) {
  const f = useField(p, {
    empty: p.value === "",
    verb: "nhập",
    check: () => {
      if (p.max !== undefined && p.value > p.max) return `Chọn ${p.noun} không muộn hơn ${p.show(p.max)}.`;
      if (p.min !== undefined && p.value < p.min) return `Chọn ${p.noun} không sớm hơn ${p.show(p.min)}.`;
      return undefined;
    },
  });
  return (
    <FieldBox {...f.box}>
      <input
        id={f.id}
        type={p.type}
        className="ui-ctl"
        value={p.value}
        min={p.min}
        max={p.max}
        disabled={p.disabled}
        onBlur={f.touch}
        onChange={(e) => {
          p.onChange(e.target.value);
        }}
        {...f.aria}
      />
    </FieldBox>
  );
}

export function DateField(p: DateFieldProps) {
  return <NativeField {...p} type="date" noun="ngày" show={dmy} />;
}

/** `value` dạng "YYYY-MM-DDTHH:mm" giờ Việt Nam. */
export type DateTimeFieldProps = DateFieldProps;

const dmyHm = (v: string) => {
  const [d = "", t = ""] = v.split("T");
  return `${t} ${dmy(d)}`.trim();
};

/** Ô ngày giờ (Task 594, "Gọi lại lúc"): cùng khung, câu lỗi và nhãn * với DateField; giờ là giờ Việt Nam. */
export function DateTimeField(p: DateTimeFieldProps) {
  return <NativeField {...p} type="datetime-local" noun="giờ" show={dmyHm} />;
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
    <div className="ui-fld" role="group" aria-labelledby={`${id}-lg`}>
      <div className="ui-lbl" id={`${id}-lg`}>
        {label}
      </div>
      <div className="ui-range">
        <div className={`ui-inp${bad ? " ui-inp-bad" : ""}${disabled === true ? " ui-inp-off" : ""}`}>
          <label htmlFor={`${id}-from`} className="ui-pre">
            Từ
          </label>
          <input
            id={`${id}-from`}
            type="datetime-local"
            className="ui-ctl"
            value={value.from}
            disabled={disabled}
            onBlur={touch}
            onChange={(e) => {
              set({ from: e.target.value, to: value.to });
            }}
          />
        </div>
        <span aria-hidden="true">→</span>
        <div className={`ui-inp${bad ? " ui-inp-bad" : ""}${disabled === true ? " ui-inp-off" : ""}`}>
          <label htmlFor={`${id}-to`} className="ui-pre">
            Đến
          </label>
          <input
            id={`${id}-to`}
            type="datetime-local"
            className="ui-ctl"
            value={value.to}
            disabled={disabled}
            onBlur={touch}
            onChange={(e) => {
              set({ from: value.from, to: e.target.value });
            }}
            aria-invalid={bad ? true : undefined}
            aria-describedby={noteId}
          />
        </div>
      </div>
      <div className="ui-range-presets">
        {PRESETS.map((pr) => (
          <button
            key={pr.kind}
            type="button"
            className="ui-chip-btn"
            disabled={disabled}
            onClick={() => {
              set(rangePreset(pr.kind, now()));
            }}
          >
            {pr.label}
          </button>
        ))}
      </div>
      {error !== undefined ? (
        <div className="ui-err" id={noteId}>
          {error}
        </div>
      ) : (
        <div className="ui-hint" id={noteId}>
          Giờ Việt Nam (UTC+7).
        </div>
      )}
    </div>
  );
}
