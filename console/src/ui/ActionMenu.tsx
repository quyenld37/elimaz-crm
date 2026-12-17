// Menu thao tác "⋯" (Task 562, mockup mục 1 Cỡ và biểu tượng): gom thao tác phụ của một dòng, một trang. Mục khóa
// nói lý do; mục nguy hiểm đứng cuối, màu đỏ. Bàn phím: ↑ ↓ chọn, Enter chạy, Escape đóng và trả focus về nút.
import { ChevronDownIcon, EllipsisIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useIsPhone } from "./useIsPhone";
import { IconButton, classesOf } from "./Button";
import { cn } from "./cn";
import { Tip } from "./Tip";

export interface ActionMenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  /** Mục khóa vì sao (hiện cạnh tên mục, không chỉ xám). */
  disabledReason?: string;
  /** Mục đang chọn (menu chọn một giá trị, vd. trạng thái): in đậm, aria-current. */
  current?: boolean;
  /** Thao tác chính của dòng bảng: laptop hiện thành nút icon cạnh "⋯" (RowActions); điện thoại vẫn trong menu. */
  icon?: RowIcon;
}

export type RowIcon = "view" | "edit" | "delete" | "copy";

const ICON_PATHS: Record<RowIcon, ReactNode> = {
  view: <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />,
  delete: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  copy: <path d="M9 9h11v11H9zM5 15H4V4h11v1" />,
};

function RowIconSvg({ name }: { name: RowIcon }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

/**
 * Cột thao tác của dòng bảng (chủ shop 16/12: "cột cuối dùng icon xem / sửa / xóa"): mục có `icon` hiện thành nút icon
 * bấm một lần; mục còn lại (và mọi mục trên điện thoại) nằm trong "⋯". Mục khóa: nút khóa, lý do ở tooltip.
 */
export function RowActions({
  label,
  items,
  disabled = false,
}: {
  label: string;
  items: readonly ActionMenuItem[];
  disabled?: boolean;
}) {
  const phone = useIsPhone();
  const shown = phone ? [] : items.filter((i) => i.icon !== undefined);
  const rest = phone ? items : items.filter((i) => i.icon === undefined);
  return (
    <span className="ui-rowact inline-flex justify-end gap-1 [&>.ui-btn]:w-tap [&>.ui-btn]:px-0">
      {shown.map((i) => (
        <IconButton
          key={i.label}
          size="sm"
          variant={i.danger === true ? "danger-line" : "secondary"}
          label={
            i.disabledReason === undefined
              ? i.label.replace(/…$/u, "")
              : `${i.label.replace(/…$/u, "")}: ${i.disabledReason}`
          }
          icon={<RowIconSvg name={i.icon ?? "view"} />}
          disabled={disabled || i.disabledReason !== undefined}
          onClick={i.onSelect}
        />
      ))}
      {rest.length > 0 && <ActionMenu label={label} items={rest} disabled={disabled} />}
    </span>
  );
}

/** Menu "⋯" dựng trên DropdownMenu của shadcn/ui (Task 704): Radix lo bàn phím (↑ ↓, Enter, Esc), trả focus về nút,
 * menu nổi lớp trên cùng, hết chỗ thì lật lên. `modal={false}`: phần còn lại của trang vẫn đọc được khi menu mở. */
export function ActionMenu({
  label,
  items,
  disabled = false,
  triggerText,
}: {
  label: string;
  items: readonly ActionMenuItem[];
  /** Nút chữ thay cho "⋯" (vd. "Đang mở ▾"): menu chọn một giá trị. `label` vẫn là tên truy cập của nút. */
  triggerText?: string;
  /** Khóa cả nút (vd. bảng đang tải lại); menu đang mở thì tự đóng. */
  disabled?: boolean;
}) {
  const [openRaw, setOpen] = useState(false);
  const open = openRaw && !disabled;
  // Đóng menu thì focus về nút ngay (Radix trả focus sau một nhịp).
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <Tip text={label}>
        <DropdownMenuTrigger
          ref={trigger}
          className={cn(
            classesOf("secondary", "sm"),
            triggerText === undefined ? "ui-btn-icon w-tap px-0" : "ui-menu-pill px-2.5 font-medium",
          )}
          aria-label={label}
          disabled={disabled}
        >
          {triggerText === undefined ? (
            <EllipsisIcon aria-hidden="true" />
          ) : (
            <span className="inline-flex items-center gap-1">
              {triggerText}
              <ChevronDownIcon aria-hidden="true" className="size-3.5" />
            </span>
          )}
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent
        align="end"
        collisionPadding={8}
        loop
        onEscapeKeyDown={() => {
          trigger.current?.focus();
        }}
        className="ui-menu z-70 w-57.5 max-w-[calc(100vw-16px)] rounded-box p-1.5"
        aria-label={label}
      >
        {items.map((item) => {
          const off = item.disabledReason !== undefined;
          return (
            <DropdownMenuItem
              key={item.label}
              variant={item.danger === true ? "destructive" : "default"}
              disabled={off}
              className={cn(
                "ui-menu-item cursor-pointer items-baseline justify-between gap-2 rounded-xs px-2.5 py-2 font-body text-small leading-[1.4]",
                item.danger === true && "ui-menu-danger rounded-t-none border-t border-rule",
                off && "ui-menu-off cursor-not-allowed text-muted-foreground opacity-100",
                item.current === true && "ui-menu-cur bg-muted font-semibold",
              )}
              aria-current={item.current === true ? "true" : undefined}
              onSelect={() => {
                trigger.current?.focus();
                item.onSelect();
              }}
            >
              <span>{item.label}</span>
              {off && <small className="text-2xs">{item.disabledReason}</small>}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
