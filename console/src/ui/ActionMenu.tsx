// Menu thao tác "⋯" (Task 562, mockup mục 1 Cỡ và biểu tượng): gom thao tác phụ của một dòng, một trang. Mục khóa
// nói lý do; mục nguy hiểm đứng cuối, màu đỏ. Bàn phím: ↑ ↓ chọn, Enter chạy, Escape đóng và trả focus về nút.
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { IconButton } from "./Button";
import "./ActionMenu.css";
import { useCloseOnOutside } from "./useCloseOnOutside";
import { useFloating } from "./useFloating";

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

const PHONE = "(max-width: 759px)";
function subscribePhone(cb: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const m = window.matchMedia(PHONE);
  m.addEventListener("change", cb);
  return () => {
    m.removeEventListener("change", cb);
  };
}
const phoneNow = (): boolean => typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches;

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
  const phone = useSyncExternalStore(subscribePhone, phoneNow, () => false);
  const shown = phone ? [] : items.filter((i) => i.icon !== undefined);
  const rest = phone ? items : items.filter((i) => i.icon === undefined);
  return (
    <span className="ui-rowact">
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
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const menu = useFloating<HTMLDivElement>("end");

  useEffect(() => {
    if (!open) return;
    const first = root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([aria-disabled="true"])');
    first?.focus();
  }, [open]);
  useCloseOnOutside(open, root, () => {
    setOpen(false);
  });

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      setOpen(false);
      trigger.current?.focus();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [
      ...(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? []),
    ];
    if (all.length === 0) return;
    const at = all.findIndex((b) => b === document.activeElement);
    const step = e.key === "ArrowDown" ? 1 : -1;
    all[(at + step + all.length) % all.length]?.focus();
  }

  return (
    <div className="ui-menu-root" ref={root} onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        className={
          triggerText === undefined
            ? "ui-btn ui-btn-secondary ui-btn-sm ui-btn-icon"
            : "ui-btn ui-btn-secondary ui-btn-sm ui-menu-pill"
        }
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={() => {
          setOpen((v) => !v);
        }}
      >
        <span aria-hidden="true">{triggerText === undefined ? "⋯" : `${triggerText} ▾`}</span>
      </button>
      {open && (
        <div ref={menu} className="ui-menu" role="menu" id={menuId} aria-label={label}>
          {items.map((item) => {
            const off = item.disabledReason !== undefined;
            return (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={[
                  "ui-menu-item",
                  item.danger === true ? "ui-menu-danger" : "",
                  off ? "ui-menu-off" : "",
                  item.current === true ? "ui-menu-cur" : "",
                ]
                  .filter((c) => c !== "")
                  .join(" ")}
                aria-disabled={off ? true : undefined}
                aria-current={item.current === true ? "true" : undefined}
                onClick={() => {
                  if (off) return;
                  setOpen(false);
                  trigger.current?.focus();
                  item.onSelect();
                }}
              >
                <span>{item.label}</span>
                {off && <small>{item.disabledReason}</small>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
