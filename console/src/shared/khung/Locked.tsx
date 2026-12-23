// Mục của Nhanh đã có chỗ trên màn nhưng chưa làm: chữ mờ, ổ khóa, không bấm được.
import { ChevronDown, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export const TEXT_LATER = "Mục có khóa sẽ làm sau";

/** Mục khóa: chữ mờ, ổ khóa; có lý do thì ghi dưới tên. */
export function LockedItem({ text, why }: { text: string; why?: string | undefined }) {
  return (
    <DropdownMenuItem disabled className="justify-between gap-3 py-1.5">
      <span>
        {text}
        {why !== undefined && <span className="block text-xs">{why}</span>}
      </span>
      <Lock aria-label="Đang khóa" className="size-3.5" />
    </DropdownMenuItem>
  );
}

export function LockedItems({ items }: { items: readonly string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={TEXT_LATER}>
      {items.map((t) => (
        <Button key={t} variant="outline" size="sm" disabled className="text-xs">
          <Lock /> {t}
        </Button>
      ))}
    </div>
  );
}

/** Như LockedItems nhưng gom vào nút "Tùy chọn khác" ở đầu khối, cho khối đã nhiều ô nhập. */
export function LockedMenu({ items }: { items: readonly string[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="max-md:h-9">
          Tùy chọn khác <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {items.map((t) => (
          <LockedItem key={t} text={t} />
        ))}
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
