// Khung popup dùng chung: đầu có biểu tượng màu theo loại việc, thân cuộn được, chân có nút. Mọi hộp hỏi lại, hộp nhập
// ngắn đều ghép từ đây để cùng một kiểu.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { keepOnToast } from "./keepOnToast";
import { useReturnFocus } from "./returnFocus";

export type PopupTone = "primary" | "danger" | "warning";
const TONE: Readonly<Record<PopupTone, string>> = {
  primary: "bg-primary-soft text-primary-strong",
  danger: "bg-st-red-bg text-st-red-fg",
  warning: "bg-st-amber-bg text-st-amber-fg",
};
const SIZE = { sm: "sm:max-w-lg", md: "sm:max-w-2xl", lg: "sm:max-w-3xl" } as const;

export function Popup({
  icon: Icon,
  tone = "primary",
  title,
  text,
  size = "sm",
  busy = false,
  dirty = false,
  closable = true,
  onClose,
  children,
}: {
  icon: LucideIcon;
  tone?: PopupTone;
  title: string;
  text: ReactNode;
  size?: keyof typeof SIZE;
  /** Đang ghi: chưa cho đóng. */
  busy?: boolean;
  /** Còn chữ chưa lưu: bấm ra ngoài và Esc không đóng, để khỏi mất chữ; nút Hủy và dấu x vẫn đóng. */
  dirty?: boolean;
  /** false: không có nút đóng, Escape không đóng (đăng nhập lại). */
  closable?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const returnFocus = useReturnFocus();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy && closable) onClose();
      }}
    >
      <DialogContent
        onInteractOutside={(e) => {
          if (dirty) e.preventDefault();
          else keepOnToast(e);
        }}
        onEscapeKeyDown={(e) => {
          if (dirty) e.preventDefault();
        }}
        onOpenAutoFocus={(e) => {
          // autoFocus của React không dùng được khi popup mở chồng lên popup khác: khung dưới kéo con trỏ về.
          const first = e.target instanceof HTMLElement ? e.target.querySelector("[data-focus-first]") : null;
          if (!(first instanceof HTMLElement)) return;
          e.preventDefault();
          first.focus();
        }}
        showCloseButton={closable}
        onCloseAutoFocus={returnFocus}
        className={cn("flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 shadow-xl", SIZE[size])}
      >
        <DialogHeader className="shrink-0 flex-row items-center gap-3.5 border-b py-4 pr-12 pl-5 has-[+[data-slot=dialog-footer]]:border-b-0">
          <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl", TONE[tone])} aria-hidden>
            <Icon className="size-5" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-base leading-6 font-semibold">{title}</DialogTitle>
            <DialogDescription className="text-small text-foreground-mid">{text}</DialogDescription>
          </div>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function PopupBody({
  className,
  onEnter,
  children,
}: {
  className?: string;
  /** Enter trong ô gõ chữ (không phải ô chọn): như bấm nút chính. */
  onEnter?: () => void;
  children: ReactNode;
}) {
  return (
    <div
      onKeyDown={(e) => {
        const el = e.target;
        // Enter đang chốt chữ của bộ gõ tiếng Việt, giữ phím, hay đang chọn trong danh sách xổ xuống thì thôi.
        if (e.key !== "Enter" || e.defaultPrevented || e.nativeEvent.isComposing || e.repeat) return;
        if (onEnter === undefined || !(el instanceof HTMLInputElement) || el.role === "combobox") return;
        e.preventDefault();
        onEnter();
      }}
      className={cn("flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5 [&>*]:shrink-0", className)}
    >
      {children}
    </div>
  );
}

export function PopupError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg">
      {children}
    </p>
  );
}

/** Dữ liệu vừa bị người khác đổi: tải bản mới rồi đóng hộp. */
export function PopupReload({ onReload, onClose }: { onReload: () => void; onClose: () => void }) {
  return (
    <Button
      variant="outline"
      className="self-start"
      onClick={() => {
        onReload();
        onClose();
      }}
    >
      Tải lại
    </Button>
  );
}

/** Nút bỏ qua bên trái, nút chính bên phải. `danger`: việc không quay lại được, nút đỏ đặc. */
export function PopupFooter({
  cancel = "Hủy",
  confirm,
  icon: Icon,
  danger = false,
  busy = false,
  disabled = false,
  focusCancel = false,
  onCancel,
  onConfirm,
}: {
  cancel?: string;
  confirm?: string;
  icon?: LucideIcon;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  /** Việc nặng: popup vừa mở thì con trỏ ở nút bỏ qua, Enter không làm việc chính. */
  focusCancel?: boolean;
  onCancel: () => void;
  onConfirm?: () => void;
}) {
  return (
    <DialogFooter className="mx-0 mb-0 shrink-0 px-5 py-3.5">
      <Button
        variant="outline"
        className="h-10 px-4 max-md:h-11"
        data-focus-first={focusCancel ? "" : undefined}
        disabled={busy}
        onClick={onCancel}
      >
        {cancel}
      </Button>
      {confirm !== undefined && (
        <Button
          className={cn(
            "h-10 px-4 max-md:h-11 sm:min-w-32",
            danger && "bg-destructive text-primary-foreground hover:bg-destructive/90",
          )}
          disabled={busy || disabled}
          onClick={onConfirm}
        >
          {busy ? <Spinner /> : Icon !== undefined && <Icon />} {confirm}
        </Button>
      )}
    </DialogFooter>
  );
}
