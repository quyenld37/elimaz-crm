// Menu trạng thái của đơn (nút Trạng thái ở danh sách, nút Thao tác ở chi tiết): mục làm được, rồi mục còn khóa.
import type { ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LockedItem, TEXT_LATER } from "../../shared/khung";
import { LATER, orderMenu, type ActKey, type MenuOrder } from "./orderMenu";

export function StatusMenu({
  o,
  can,
  hide = [],
  onAct,
  children,
}: {
  o: MenuOrder;
  can: (perm: string) => boolean;
  /** Việc đã có chỗ bấm riêng ở màn đang mở. */
  hide?: readonly ActKey[];
  onAct: (act: ActKey) => void;
  children: ReactNode;
}) {
  const items = orderMenu(o, can).filter((m) => m.act === undefined || !hide.includes(m.act));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {items.map(({ text, act, why, danger }) =>
          act === undefined ? (
            <LockedItem key={text} text={text} why={why} />
          ) : (
            <DropdownMenuItem
              key={act}
              className="py-1.5"
              variant={danger === true ? "destructive" : "default"}
              onSelect={() => {
                onAct(act);
              }}
            >
              {text}
            </DropdownMenuItem>
          ),
        )}
        <DropdownMenuSeparator />
        {LATER.map((m) => (
          <LockedItem key={m.text} text={m.text} />
        ))}
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
