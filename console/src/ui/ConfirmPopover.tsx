// Hỏi lại tại chỗ (xóa nhỏ, chủ shop 17/12): Popover của shadcn/ui gắn cạnh nút vừa bấm, thay hộp thoại giữa màn.
// Focus vào nút mang data-autofocus ("Không xóa"/"Hủy") để Enter lỡ tay không xóa; Esc, bấm ra ngoài = không làm.
// Xóa lớn phải gõ chữ xác nhận, hay cần nhập lý do, vẫn dùng hộp thoại.
import { useId, useState, type ReactNode } from "react";
import { Popover, PopoverAnchor, PopoverContent, PopoverHeader, PopoverTitle } from "@/components/ui/popover";
import { Button } from "./Button";

let lastPressed: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    (e) => {
      const t = e.target instanceof Element ? e.target.closest<HTMLElement>("button,a,[role=menuitem]") : null;
      lastPressed = t;
    },
    true,
  );
  // Bàn phím: nút đang focus là nút được bấm.
  document.addEventListener(
    "keydown",
    () => {
      lastPressed = null;
    },
    true,
  );
}

/**
 * Nút đã mở câu hỏi. Bấm một mục của menu thao tác thì menu đóng ngay: lấy nút mở menu (aria-controls trỏ tới menu).
 */
export function anchorOf(focused: Element | null): HTMLElement | null {
  // Safari không focus nút khi bấm chuột: ưu tiên nút vừa bấm (ghi lúc pointerdown), không có thì phần tử đang focus.
  const pressed = lastPressed?.isConnected === true ? lastPressed : null;
  const el = pressed ?? focused;
  if (!(el instanceof HTMLElement) || el === document.body) return null;
  const menu = el.closest<HTMLElement>("[role=menu]");
  if (menu === null) return el;
  return menu.id === "" ? null : document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(menu.id)}"]`);
}

export function AnchoredConfirm({
  anchor,
  title,
  children,
  actions,
  busy = false,
  onDismiss,
}: {
  anchor: HTMLElement | null;
  title: string;
  children?: ReactNode;
  /** Hàng nút; nút nhận focus đầu mang data-autofocus. */
  actions: ReactNode;
  busy?: boolean;
  onDismiss: () => void;
}) {
  const titleId = useId();
  const hintId = useId();
  return (
    <Popover
      open
      onOpenChange={(o) => {
        if (!o && !busy) onDismiss();
      }}
    >
      <PopoverAnchor virtualRef={{ current: anchor ?? document.body }} />
      <PopoverContent
        role="alertdialog"
        aria-labelledby={titleId}
        aria-describedby={children === undefined ? undefined : hintId}
        aria-busy={busy ? true : undefined}
        align="end"
        collisionPadding={8}
        className="w-80 max-w-[calc(100vw-16px)] gap-3"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          const box = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
          box?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
        }}
        onCloseAutoFocus={(e) => {
          if (anchor?.isConnected === true) {
            e.preventDefault();
            anchor.focus();
          }
        }}
      >
        <PopoverHeader>
          <PopoverTitle id={titleId} className="wrap-anywhere">
            {title}
          </PopoverTitle>
          {children !== undefined && (
            <div id={hintId} className="grid gap-2 text-sm text-muted-foreground wrap-anywhere">
              {children}
            </div>
          )}
        </PopoverHeader>
        <div className="flex flex-wrap justify-end gap-2">{actions}</div>
      </PopoverContent>
    </Popover>
  );
}

/** Hỏi lại có trạng thái đang ghi (nút xác nhận quay, popover giữ mở tới khi xong). Neo vào nút đang focus lúc mở. */
export function ConfirmPopover(p: {
  title: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  pending?: boolean;
  disabled?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const [anchor] = useState(() => anchorOf(document.activeElement));
  const pending = p.pending === true;
  return (
    <AnchoredConfirm
      anchor={anchor}
      title={p.title}
      busy={pending}
      onDismiss={p.onCancel}
      actions={
        <>
          <Button size="sm" variant="secondary" disabled={pending} data-autofocus="" onClick={p.onCancel}>
            {p.cancelLabel ?? "Hủy"}
          </Button>
          <Button
            size="sm"
            variant={p.danger === false ? "primary" : "danger"}
            loading={pending}
            disabled={p.disabled}
            onClick={p.onConfirm}
          >
            {p.confirmLabel}
          </Button>
        </>
      }
    >
      {p.children}
    </AnchoredConfirm>
  );
}
