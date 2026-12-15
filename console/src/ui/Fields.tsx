// Ô chữ, tiền, SĐT, tìm, chọn (Task 567, mockup bộ component mục 2). Mỗi ô: nhãn ở trên, gợi ý hoặc lỗi dưới; lỗi
// tại chỗ hiện khi rời ô (HV26). Ô chỉ giữ giá trị do màn đưa vào (controlled), không tự gọi API.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Combobox } from "./Combobox";
import { FieldBox, useField } from "./Field";
import { formatPhone, groupDigits, isPasteableMoney, normalizePhone, parseMoneyInput, phoneError } from "./fieldFormat";

interface FieldBase {
  label: string;
  /** Ẩn nhãn hiện trên màn, giữ cho trình đọc màn hình (ô trên thanh lọc). */
  hideLabel?: boolean;
  required?: boolean;
  hint?: string;
  /** Lỗi từ máy chủ (vd. mã đã có): hiện ngay. */
  error?: string;
  disabled?: boolean;
}

export interface TextFieldProps extends FieldBase {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Ô nhiều dòng; kèm `maxLength` thì có bộ đếm "n / tối đa". */
  multiline?: boolean;
  /** Số dòng thấy được của ô nhiều dòng (mặc định 3). */
  rows?: number;
  maxLength?: number;
  readOnly?: boolean;
  /** Chữ nhỏ trước/sau giá trị (vd. đơn vị). */
  prefix?: string;
  suffix?: string;
  /** Kiểm tại chỗ; chạy khi ô không trống, hiện sau khi rời ô. */
  validate?: (value: string) => string | undefined;
  name?: string;
  autoComplete?: string;
}

export function TextField(p: TextFieldProps) {
  const f = useField(p, {
    empty: p.value.trim() === "",
    verb: "nhập",
    check: p.validate !== undefined ? () => p.validate?.(p.value) : undefined,
  });
  const common = {
    id: f.id,
    name: p.name,
    value: p.value,
    // Chủ shop 16/12: mọi ô có chữ gợi ý; màn không truyền thì dùng "Nhập <tên ô>" (ô khóa, chỉ đọc thì không cần).
    placeholder:
      p.placeholder ?? (p.readOnly === true || p.disabled === true ? undefined : `Nhập ${p.label.toLowerCase()}`),
    disabled: p.disabled,
    readOnly: p.readOnly,
    maxLength: p.maxLength,
    autoComplete: p.autoComplete,
    onBlur: f.touch,
    ...f.aria,
  };
  return (
    <FieldBox {...f.box} readOnly={p.readOnly} extra={p.multiline === true ? "ui-inp-area" : undefined}>
      <>
        {p.prefix !== undefined && <span className="ui-pre">{p.prefix}</span>}
        {p.multiline === true ? (
          <textarea
            {...common}
            className="ui-ctl"
            rows={p.rows ?? 3}
            onChange={(e) => {
              p.onChange(e.target.value);
            }}
          />
        ) : (
          <input
            {...common}
            type="text"
            className="ui-ctl"
            onChange={(e) => {
              p.onChange(e.target.value);
            }}
          />
        )}
        {p.suffix !== undefined && <span className="ui-aff">{p.suffix}</span>}
        {p.multiline === true && p.maxLength !== undefined && (
          <span className="ui-cnt">{`${String(p.value.length)} / ${String(p.maxLength)}`}</span>
        )}
      </>
    </FieldBox>
  );
}

/**
 * Backspace ngay sau dấu chấm nhóm (hay Delete ngay trước nó) chỉ xóa dấu chấm, mà dấu chấm tự mọc lại nên con trỏ
 * kẹt: nhảy qua dấu chấm để lần bấm này xóa đúng chữ số.
 */
function skipGroupDot(e: KeyboardEvent<HTMLInputElement>) {
  const el = e.currentTarget;
  if (el.selectionStart !== el.selectionEnd || el.selectionStart === null) return;
  const at = el.selectionStart;
  const back = e.key === "Backspace" && el.value[at - 1] === ".";
  const fwd = e.key === "Delete" && el.value[at] === ".";
  if (!back && !fwd) return;
  e.preventDefault();
  const to = back ? at - 1 : at + 1;
  el.setSelectionRange(to, to);
}

export interface MoneyFieldProps extends FieldBase {
  /** Số nguyên không âm (đồng, hoặc % khi `unit="%"`); null là trống. */
  value: number | null;
  onChange: (value: number | null) => void;
  unit?: string;
  min?: number;
  max?: number;
  /** Mặc định "0" (mockup bộ component mục 9: "Giá bán * 0 đ"). */
  placeholder?: string;
  name?: string;
}

/** Tiền và số nguyên: tự thêm dấu chấm, không nhận chữ, số âm, thập phân; tối đa 15 chữ số. */
export function MoneyField(p: MoneyFieldProps) {
  const unit = p.unit ?? "đ";
  const f = useField(p, {
    empty: p.value === null,
    verb: "nhập",
    check: () => {
      if (p.value === null) return undefined;
      if (p.max !== undefined && p.value > p.max) return `Tối đa ${groupDigits(p.max)} ${unit}.`;
      if (p.min !== undefined && p.value < p.min) return `Tối thiểu ${groupDigits(p.min)} ${unit}.`;
      return undefined;
    },
  });
  return (
    <FieldBox {...f.box}>
      <>
        <input
          id={f.id}
          name={p.name}
          type="text"
          inputMode="numeric"
          className="ui-ctl ui-num"
          value={p.value === null ? "" : groupDigits(p.value)}
          placeholder={p.placeholder ?? "0"}
          disabled={p.disabled}
          onBlur={f.touch}
          onPaste={(e) => {
            if (!isPasteableMoney(e.clipboardData.getData("text"))) e.preventDefault();
          }}
          onDrop={(e) => {
            if (!isPasteableMoney(e.dataTransfer.getData("text"))) e.preventDefault();
          }}
          onKeyDown={skipGroupDot}
          onChange={(e) => {
            // Trình duyệt tự điền (insertReplacementText) thay cả ô: chỉ nhận kiểu "1800000" hay "1.800.000".
            const kind = e.nativeEvent instanceof InputEvent ? e.nativeEvent.inputType : undefined;
            if (kind === "insertReplacementText" && !isPasteableMoney(e.target.value)) return;
            const parsed = parseMoneyInput(e.target.value);
            if (parsed !== undefined) p.onChange(parsed.value);
          }}
          {...f.aria}
        />
        <span className="ui-aff">{unit}</span>
      </>
    </FieldBox>
  );
}

export interface PhoneFieldProps extends FieldBase {
  /** Số liền đã chuẩn hóa, vd. "0912345678". */
  value: string;
  onChange: (value: string) => void;
  name?: string;
}

/** Gõ kiểu nào cũng được (+84, dấu cách, chấm): giá trị lưu là số liền, ô hiện nhóm 4-3-3. */
export function PhoneField(p: PhoneFieldProps) {
  const f = useField(p, {
    empty: p.value === "",
    verb: "nhập",
    check: () => phoneError(p.value),
  });
  return (
    <FieldBox {...f.box}>
      <>
        <span className="ui-pre">+84</span>
        <input
          id={f.id}
          name={p.name}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          className="ui-ctl ui-num"
          value={formatPhone(p.value)}
          placeholder="0912 345 678"
          disabled={p.disabled}
          onBlur={f.touch}
          onChange={(e) => {
            p.onChange(normalizePhone(e.target.value));
          }}
          {...f.aria}
        />
      </>
    </FieldBox>
  );
}

export interface SearchFieldProps {
  /** Tên đọc được của ô (không hiện chữ nhãn; ô tìm dùng chữ gợi ý). */
  label: string;
  onSearch: (query: string) => void;
  defaultValue?: string;
  placeholder?: string;
  /** Mặc định 300 ms (mockup: tìm sau khi ngừng gõ 0,3 giây). */
  debounceMs?: number;
}

/** Ô tìm: chỉ gọi `onSearch` sau khi ngừng gõ; Enter và ✕ tìm ngay; không tìm lúc mới hiện. */
export function SearchField({ label, onSearch, defaultValue = "", placeholder, debounceMs = 300 }: SearchFieldProps) {
  const [text, setText] = useState(defaultValue);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(onSearch);
  useEffect(() => {
    latest.current = onSearch;
  }, [onSearch]);
  useEffect(
    () => () => {
      if (timer.current !== undefined) clearTimeout(timer.current);
    },
    [],
  );
  const cancel = () => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = undefined;
  };
  const fireNow = (q: string) => {
    cancel();
    latest.current(q);
  };
  return (
    <div className="ui-inp ui-search">
      <span className="ui-search-ic" aria-hidden="true">
        ⌕
      </span>
      <input
        type="search"
        aria-label={label}
        className="ui-ctl"
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          const q = e.target.value;
          setText(q);
          cancel();
          timer.current = setTimeout(() => {
            timer.current = undefined;
            latest.current(q);
          }, debounceMs);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") fireNow(text);
        }}
      />
      {text !== "" && (
        <button
          type="button"
          className="ui-x"
          aria-label="Xóa chữ tìm"
          onClick={() => {
            setText("");
            fireNow("");
          }}
        >
          ✕
        </button>
      )}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  /** Chữ phụ (mã…), chỉ hiện ở dạng có ô tìm. */
  meta?: string;
}

export interface SelectProps extends FieldBase {
  options: SelectOption[];
  /** "" là chưa chọn. */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  name?: string;
}

/** Số lựa chọn từ đó ô chọn có thêm ô tìm. */
export const SELECT_SEARCH_OVER = 7;

/** Ô chọn một: mũi tên nằm trong ô; trên 7 lựa chọn thì thành ô có tìm. */
export function Select(p: SelectProps) {
  if (p.options.length > SELECT_SEARCH_OVER) {
    return (
      <Combobox
        label={p.label}
        hideLabel={p.hideLabel}
        required={p.required}
        hint={p.hint}
        error={p.error}
        disabled={p.disabled}
        placeholder={p.placeholder}
        options={p.options}
        value={p.value === "" ? null : p.value}
        onChange={(v) => {
          p.onChange(v ?? "");
        }}
      />
    );
  }
  return <NativeSelect {...p} />;
}

function NativeSelect(p: SelectProps) {
  const f = useField(p, {
    empty: p.value === "",
    verb: "chọn",
  });
  return (
    <FieldBox {...f.box} extra="ui-inp-sel">
      <>
        <select
          id={f.id}
          name={p.name}
          className="ui-ctl"
          value={p.value}
          disabled={p.disabled}
          onBlur={f.touch}
          onChange={(e) => {
            p.onChange(e.target.value);
          }}
          {...f.aria}
        >
          {p.placeholder !== undefined && <option value="">{p.placeholder}</option>}
          {p.options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <span className="ui-chev" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </>
    </FieldBox>
  );
}
