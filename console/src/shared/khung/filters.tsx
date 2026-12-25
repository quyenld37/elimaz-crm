// Ô lọc và ô tìm trên thanh bộ lọc của danh sách.
import { Lock, Search, X } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "cn";
import { RANGES, RANGE_TEXT } from "./range";

/** Giá trị của ô chọn khi không lọc (Select không nhận chuỗi rỗng). */
const NONE = "none";

/** `locked`: mục của Nhanh chưa làm được, hiện đúng chỗ, có khóa. */
export interface Choice {
  id: string;
  label: string;
  locked?: boolean;
}

export function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  /** Tên ô, cũng là dòng "không lọc". */
  label: string;
  value: string;
  options: readonly Choice[];
  onChange: (v: string) => void;
}) {
  return (
    <Select
      value={value === "" ? NONE : value}
      onValueChange={(v) => {
        onChange(v === NONE ? "" : v);
      }}
    >
      <SelectTrigger
        aria-label={label}
        className={cn("w-full data-[size=default]:h-9 md:w-auto md:max-w-52", value !== "" && "border-primary")}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{label}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id} disabled={o.locked === true}>
            {o.label}
            {o.locked === true && <Lock aria-label="Đang khóa" className="size-3.5" />}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Các kỳ lọc trong SelectContent. */
export const RangeOptions = () =>
  RANGES.map((r) => (
    <SelectItem key={r} value={r}>
      {RANGE_TEXT[r]}
    </SelectItem>
  ));

export function SearchBox({
  label,
  placeholder,
  value,
  onChange,
  maxLength,
  className,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  maxLength: number;
  className?: string;
}) {
  return (
    <InputGroup className={cn("h-9", className)}>
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput
        aria-label={label}
        placeholder={placeholder}
        maxLength={maxLength}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
      {value !== "" && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label={`Xóa ô ${label}`}
            onClick={() => {
              onChange("");
            }}
          >
            <X />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}
