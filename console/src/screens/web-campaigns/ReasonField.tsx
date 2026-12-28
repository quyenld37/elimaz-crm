import { Input } from "@/components/ui/input";
import { INPUT, Labeled } from "../../shared/khung";
import { REASON_MAX } from "./campaignRules";

/** Lý do bắt buộc khi bật, tạm dừng, xóa. */
export function ReasonField({
  placeholder,
  disabled,
  value,
  onChange,
}: {
  placeholder: string;
  disabled: boolean;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Labeled id="cd-ly-do" label="Lý do *" error={undefined}>
      <Input
        id="cd-ly-do"
        className={INPUT}
        autoComplete="off"
        maxLength={REASON_MAX}
        placeholder={placeholder}
        disabled={disabled}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
    </Labeled>
  );
}
