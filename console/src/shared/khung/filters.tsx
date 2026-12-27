// Ô lọc và ô tìm trên thanh bộ lọc của danh sách.
import type { ReactNode } from "react";
import { Lock, Search, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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

/** Ô lọc theo danh sách có mã (nguồn, kho, nhân viên): `all` là dòng "không lọc", giá trị "" là không lọc. */
export function AllSelect({
  label,
  all,
  value,
  options,
  className,
  onChange,
}: {
  label: string;
  all: string;
  value: string;
  options: readonly { id: string; name: string }[];
  /** Bề rộng ô, mỗi màn một khác. */
  className: string;
  onChange: (v: string) => void;
}) {
  return (
    <Select
      value={value === "" ? "all" : value}
      onValueChange={(v) => {
        onChange(v === "all" ? "" : v);
      }}
    >
      <SelectTrigger aria-label={label} className={cn("data-[size=default]:h-9", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{all}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.name}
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

/** Nút "Lọc thêm" (điện thoại: "Lọc") và hộp chứa các ô lọc còn lại. */
export function MoreFilters({ phone, children }: { phone: boolean; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="lg">
          <SlidersHorizontal /> {phone ? "Lọc" : "Lọc thêm"}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex max-h-[70svh] w-72 flex-col gap-3 overflow-y-auto">
        {children}
      </PopoverContent>
    </Popover>
  );
}
