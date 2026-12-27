// Ô nhập của một món trong đơn, dùng chung cho bảng của màn Đơn hàng và bản gọn trong Hộp chat.
import { Minus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "cn";
import { INPUT, formatCount, moneyInput } from "../../shared/khung";
import { qtyOf, type Discount } from "./formRules";

/** Nhãn tồn của một món: xanh khi đủ bán. */
export function StockChip({ available, qty }: { available: number | undefined; qty: number }) {
  if (available === undefined) return null;
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2 font-semibold tabular-nums",
        available >= qty ? "bg-st-green-bg text-st-green-fg" : "bg-st-red-bg text-st-red-fg",
      )}
    >
      Tồn {formatCount(available)}
    </span>
  );
}

export function RemoveButton({
  name,
  disabled,
  className,
  onClick,
}: {
  name: string;
  disabled: boolean;
  className: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn("text-muted-foreground", className)}
      aria-label={`Bỏ ${name}`}
      disabled={disabled}
      onClick={onClick}
    >
      <Trash2 />
    </Button>
  );
}

export function Stepper({
  name,
  value,
  disabled,
  invalid,
  className,
  onChange,
}: {
  name: string;
  value: string;
  disabled: boolean;
  invalid: boolean;
  className?: string;
  onChange: (v: string) => void;
}) {
  const n = qtyOf({ qty: value });
  return (
    <InputGroup className={cn(INPUT, className)}>
      <InputGroupAddon className="pl-1.5">
        <InputGroupButton
          size="icon-xs"
          aria-label={`Bớt ${name}`}
          disabled={disabled}
          onClick={() => {
            // Không khóa nút ở 1: InputGroup có nút khóa là mờ cả ô.
            onChange(String(Math.max(1, n - 1)));
          }}
        >
          <Minus />
        </InputGroupButton>
      </InputGroupAddon>
      <InputGroupInput
        aria-label={`Số lượng ${name}`}
        placeholder="SL"
        inputMode="numeric"
        className="px-0 text-center tabular-nums"
        maxLength={4}
        disabled={disabled}
        aria-invalid={invalid}
        value={value}
        onChange={(e) => {
          onChange(e.target.value.replace(/\D/gu, ""));
        }}
      />
      <InputGroupAddon align="inline-end" className="pr-1.5">
        <InputGroupButton
          size="icon-xs"
          aria-label={`Thêm ${name}`}
          disabled={disabled}
          onClick={() => {
            onChange(String(n + 1));
          }}
        >
          <Plus />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}

export function DiscountInput({
  id,
  label,
  value,
  disabled,
  invalid = false,
  onChange,
}: {
  id?: string;
  label: string;
  value: Discount;
  disabled: boolean;
  invalid?: boolean;
  onChange: (d: Discount) => void;
}) {
  return (
    <InputGroup className={INPUT}>
      <InputGroupInput
        id={id}
        aria-label={label}
        inputMode="decimal"
        placeholder="0"
        className="text-right tabular-nums"
        disabled={disabled}
        aria-invalid={invalid}
        value={value.text}
        onChange={(e) => {
          onChange({ ...value, text: e.target.value });
        }}
        onBlur={() => {
          // "50000" → "50.000" khi rời ô, để đọc số không nhầm.
          if (value.unit === "đ" && /^\d+$/u.test(value.text))
            onChange({ ...value, text: moneyInput(Number(value.text)) });
        }}
      />
      <InputGroupAddon align="inline-end" className="gap-0.5 pr-1">
        {(["đ", "%"] as const).map((unit) => (
          <InputGroupButton
            key={unit}
            size="icon-xs"
            aria-pressed={value.unit === unit}
            aria-label={`${label} theo ${unit === "đ" ? "đồng" : "phần trăm"}`}
            className={cn(value.unit === unit && "bg-primary-soft text-primary-strong")}
            disabled={disabled}
            onClick={() => {
              if (value.unit !== unit) onChange({ text: "", unit });
            }}
          >
            {unit}
          </InputGroupButton>
        ))}
      </InputGroupAddon>
    </InputGroup>
  );
}
