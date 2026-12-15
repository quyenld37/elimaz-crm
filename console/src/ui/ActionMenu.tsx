// Menu thao tác "⋯" (Task 562, mockup mục 1 Cỡ và biểu tượng): gom thao tác phụ của một dòng, một trang. Mục khóa
// nói lý do; mục nguy hiểm đứng cuối, màu đỏ. Bàn phím: ↑ ↓ chọn, Enter chạy, Escape đóng và trả focus về nút.
import { useEffect, useId, useRef, useState } from "react";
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
