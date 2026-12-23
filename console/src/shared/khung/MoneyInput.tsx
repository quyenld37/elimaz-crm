import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { moneyInput } from "./format";

/** Chiều cao ô nhập: máy tính 36, điện thoại 44. */
export const INPUT = "h-9 max-md:h-11";

export function MoneyInput({
  id,
  label,
  placeholder,
  value,
  disabled,
  invalid = false,
  className = INPUT,
  onChange,
  onDone,
}: {
  id?: string;
  label: string;
  placeholder: string;
  value: string;
  disabled: boolean;
  invalid?: boolean;
  className?: string;
  onChange: (v: string) => void;
  /** Rời ô hoặc bấm Enter. */
  onDone?: (() => void) | undefined;
}) {
  return (
    <InputGroup className={className}>
      <InputGroupInput
        id={id}
        aria-label={label}
        inputMode="numeric"
        placeholder={placeholder}
        className="text-right tabular-nums"
        disabled={disabled}
        aria-invalid={invalid}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={() => {
          if (/^\d+$/u.test(value)) onChange(moneyInput(Number(value)));
          onDone?.();
        }}
      />
      <InputGroupAddon align="inline-end">đ</InputGroupAddon>
    </InputGroup>
  );
}
