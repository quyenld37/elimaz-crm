// Thông báo nhanh (Task 562, mockup bộ component mục 5) = Sonner của shadcn/ui (Task 704): góc dưới giữa màn, tự tắt
// sau 5 giây; thông báo có nút việc ("Hoàn tác" sau khi xóa) giữ 10 giây; lỗi không tự tắt (người dùng thấy rồi mới
// đóng); tối đa 3 cái, cái cũ nhất nhường chỗ. Gọi `toast(...)` từ bất kỳ đâu; `<ToastHost />` đặt một lần ở khung ứng dụng.
import { XIcon } from "lucide-react";
import { toast as sonner } from "sonner";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { cn } from "./cn";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  tone?: "ok" | "err";
  /** "Hoàn tác" (sau khi xóa) hoặc "Thử lại" (sau lỗi). */
  action?: ToastAction;
  /** Ghi đè thời gian hiện (ms); 0 là không tự tắt. */
  durationMs?: number;
}

export const TOAST_MS = 5000;
export const TOAST_UNDO_MS = 10_000;
/** Tối đa bấy nhiêu thông báo cùng lúc; cái cũ nhất nhường chỗ. */
export const TOAST_MAX = 3;

let live: number[] = [];
let nextId = 1;

function forget(id: number): void {
  live = live.filter((x) => x !== id);
}

export function dismissToast(id: number): void {
  forget(id);
  sonner.dismiss(id);
}

function Body({
  id,
  message,
  tone,
  action,
}: {
  id: number;
  message: string;
  tone: "ok" | "err";
  action?: ToastAction;
}) {
  return (
    <div
      className={cn(
        "ui-toast flex w-max max-w-[calc(100vw-32px)] items-center gap-3.5 rounded-box bg-ink px-3.5 py-2.5 font-body text-small text-paper shadow-pop",
        tone === "err" && "ui-toast-err bg-buy",
      )}
      role={tone === "err" ? "alert" : "status"}
    >
      <span>{message}</span>
      {action !== undefined && (
        <Button
          variant="link"
          size="sm"
          className="ui-toast-act min-h-tap px-0 font-semibold text-paper"
          onClick={() => {
            dismissToast(id);
            action.onClick();
          }}
        >
          {action.label}
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        className="ui-toast-x text-paper hover:bg-paper/15 hover:text-paper"
        aria-label="Đóng thông báo"
        onClick={() => {
          dismissToast(id);
        }}
      >
        <XIcon />
      </Button>
    </div>
  );
}

/** Hiện một thông báo nhanh; trả mã để tắt tay bằng `dismissToast`. */
export function toast(message: string, opts: ToastOptions = {}): number {
  const tone = opts.tone ?? "ok";
  const id = nextId++;
  live = [...live, id];
  for (const old of live.slice(0, Math.max(0, live.length - TOAST_MAX))) dismissToast(old);
  const ms = opts.durationMs ?? (tone === "err" ? 0 : opts.action !== undefined ? TOAST_UNDO_MS : TOAST_MS);
  sonner.custom(() => <Body id={id} message={message} tone={tone} action={opts.action} />, {
    id,
    duration: ms > 0 ? ms : Infinity,
    onAutoClose: () => {
      forget(id);
    },
    onDismiss: () => {
      forget(id);
    },
  });
  return id;
}

/** Xóa hết thông báo (dùng ở test). */
export function clearToasts(): void {
  for (const id of [...live]) dismissToast(id);
}

export function ToastHost() {
  return (
    <Toaster
      theme="light"
      position="bottom-center"
      visibleToasts={TOAST_MAX}
      offset={24}
      containerAriaLabel="Thông báo nhanh"
      className="ui-toasts z-80"
    />
  );
}
