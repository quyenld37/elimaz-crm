// Thông báo nhanh (Task 562, mockup bộ component mục 5): góc dưới giữa màn, tự tắt sau 5 giây; thông báo có nút việc
// ("Hoàn tác" sau khi xóa) giữ 10 giây; lỗi không tự tắt (người dùng thấy rồi mới đóng). Gọi `toast(...)` từ bất kỳ
// đâu; `<ToastHost />` đặt một lần ở khung ứng dụng.
import { cn } from "./cn";
import { useSyncExternalStore } from "react";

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

interface ToastItem {
  id: number;
  message: string;
  tone: "ok" | "err";
  action: ToastAction | undefined;
}

export const TOAST_MS = 5000;
export const TOAST_UNDO_MS = 10_000;
/** Tối đa bấy nhiêu thông báo cùng lúc; cái cũ nhất nhường chỗ. */
export const TOAST_MAX = 3;

let items: readonly ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit(): void {
  for (const l of listeners) l();
}

export function dismissToast(id: number): void {
  const t = timers.get(id);
  if (t !== undefined) clearTimeout(t);
  timers.delete(id);
  if (!items.some((i) => i.id === id)) return;
  items = items.filter((i) => i.id !== id);
  emit();
}

/** Hiện một thông báo nhanh; trả mã để tắt tay bằng `dismissToast`. */
export function toast(message: string, opts: ToastOptions = {}): number {
  const tone = opts.tone ?? "ok";
  const id = nextId++;
  items = [...items, { id, message, tone, action: opts.action }];
  for (const old of items.slice(0, Math.max(0, items.length - TOAST_MAX))) dismissToast(old.id);
  const ms = opts.durationMs ?? (tone === "err" ? 0 : opts.action !== undefined ? TOAST_UNDO_MS : TOAST_MS);
  if (ms > 0) {
    timers.set(
      id,
      setTimeout(() => {
        dismissToast(id);
      }, ms),
    );
  }
  emit();
  return id;
}

/** Xóa hết thông báo (dùng ở test). */
export function clearToasts(): void {
  for (const i of [...items]) dismissToast(i.id);
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function ToastHost() {
  const list = useSyncExternalStore(
    subscribe,
    () => items,
    () => items,
  );
  if (list.length === 0) return null;
  return (
    <div
      className="ui-toasts fixed bottom-6 left-1/2 z-80 grid w-max max-w-[calc(100vw-32px)] -translate-x-1/2 gap-2"
      role="region"
      aria-label="Thông báo nhanh"
    >
      {list.map((t) => (
        <div
          className={cn(
            "ui-toast flex items-center gap-3.5 rounded-box bg-ink px-3.5 py-2.5 text-small text-paper shadow-pop",
            t.tone === "err" && "ui-toast-err bg-buy",
          )}
          key={t.id}
          role={t.tone === "err" ? "alert" : "status"}
        >
          <span>{t.message}</span>
          {t.action !== undefined && (
            <button
              type="button"
              className="ui-toast-act min-h-tap cursor-pointer border-0 bg-transparent font-body text-small leading-none font-semibold text-paper underline underline-offset-3"
              onClick={() => {
                dismissToast(t.id);
                t.action?.onClick();
              }}
            >
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            className="ui-toast-x min-h-tap min-w-tap cursor-pointer border-0 bg-transparent text-md leading-none text-paper"
            aria-label="Đóng thông báo"
            onClick={() => {
              dismissToast(t.id);
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
