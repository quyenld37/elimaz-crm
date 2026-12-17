// Danh sách gợi ý dưới ô gõ (tìm khách, sản phẩm, xã/phường, nhà cung cấp, nhãn, mẫu trả lời, tài khoản kênh):
// ItemGroup + Item của shadcn/ui với vai listbox/option. Bàn phím (↑ ↓ Enter Esc) do ô gõ của màn lo (useCombo); dòng
// chỉ vẽ trạng thái. Dáng (đệm, nền dòng sáng) theo lớp của màn; ở đây chỉ bỏ đệm, viền, góc bo mặc định của Item.
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { Item, ItemGroup } from "@/components/ui/item";
import { cn } from "./cn";

export function SuggestList({
  id,
  label,
  className,
  onMouseDown,
  children,
}: {
  id?: string;
  label: string;
  className?: string;
  /** Giữ focus ở ô gõ khi bấm một dòng (Safari đóng danh sách trước click). */
  onMouseDown?: (e: MouseEvent) => void;
  children: ReactNode;
}) {
  return (
    <ItemGroup
      role="listbox"
      id={id}
      aria-label={label}
      className={cn("ui-sugg gap-0", className)}
      onMouseDown={onMouseDown}
    >
      {children}
    </ItemGroup>
  );
}

export interface SuggestOptionProps {
  selected: boolean;
  disabled?: boolean;
  className?: string;
  label?: string;
  tabIndex?: number;
  onClick?: () => void;
  onMouseEnter?: () => void;
  onMouseDown?: (e: MouseEvent) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
}

export function SuggestOption({ selected, disabled, className, label, ...rest }: SuggestOptionProps) {
  return (
    <Item
      role="option"
      aria-selected={selected}
      aria-disabled={disabled === true ? true : undefined}
      aria-label={label}
      className={cn(
        "ui-sugg-opt cursor-pointer flex-nowrap gap-0 rounded-none border-0 p-0 text-[length:inherit] aria-disabled:cursor-not-allowed",
        className,
      )}
      {...rest}
    />
  );
}
