// Mục của Nhanh đã có chỗ trên màn nhưng chưa làm: chữ mờ, ổ khóa, không bấm được.
import type { ReactNode } from "react";
import { ChevronDown, Lock, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import { Section } from "./blocks";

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

/** Tab chưa làm trong hàng tab của popup; `className` như các tab bấm được cạnh nó. */
export function LockedTabs({ items, className }: { items: readonly string[]; className: string }) {
  return items.map((t) => (
    <TabsTrigger key={t} value={t} disabled className={className}>
      {t} <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />
    </TabsTrigger>
  ));
}

/** Như LockedItems nhưng gom vào một nút ("Tùy chọn khác" ở đầu khối đã nhiều ô nhập, "Thao tác" của danh sách). */
export function LockedMenu({
  items,
  label = "Tùy chọn khác",
  size = "sm",
}: {
  items: readonly string[];
  label?: string;
  size?: "sm" | "lg";
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size={size} className="max-md:h-9">
          {label} <ChevronDown />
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

/** Nút Thêm mới của danh sách: `children` là các mục bấm được, `later` là mục còn khóa. */
export function CreateMenu({ later, className, children }: { later: string; className?: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="lg" className={cn("h-10", className)}>
          <Plus /> Thêm mới <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {children}
        <LockedItem text={later} />
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Cả một khối chưa làm: đủ tên mục như Nhanh, mỗi mục một ổ khóa. */
export function LockedSection({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <Section title={title} aside={<span className="text-xs text-muted-foreground">{TEXT_LATER}</span>}>
      <ul className="grid gap-x-6 md:grid-cols-2 xl:grid-cols-3">
        {items.map((t) => (
          <li
            key={t}
            aria-disabled="true"
            className="flex min-h-9 items-center justify-between gap-3 py-1.5 text-muted-foreground"
          >
            {t}
            <Lock aria-label="Đang khóa" className="size-3.5 shrink-0" />
          </li>
        ))}
      </ul>
    </Section>
  );
}
