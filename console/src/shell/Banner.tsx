// Băng báo trên đầu nội dung: hết phiên (che các băng khác, có nút tải lại), mất mạng, máy chủ ngừng, đang nối lại.
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import type { RealtimeState } from "../realtime/client";

export const TEXT_RECONNECTING = "Mất kết nối, đang nối lại";
export const TEXT_SESSION_EXPIRED = "Phiên đã hết hạn. Tải lại trang để đăng nhập lại.";
export const TEXT_API_DOWN = "Hệ thống tạm ngừng, đang thử lại";
const TEXT_OFFLINE = "Mất mạng, đang nối lại… Dữ liệu trên màn có thể cũ.";

export interface BannerProps {
  /** Trạng thái lớp realtime; null khi chưa nối lần nào. */
  realtime: RealtimeState | null;
  /** /health/live không trả lời. */
  apiDown: boolean;
  /** Đang nối lại: tải lại số liệu của màn đang mở, không tải lại trang. */
  onRefresh?: () => void;
}

const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

export function Banner({ realtime, apiDown, onRefresh }: BannerProps) {
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const expired = realtime === "session_expired";
  const text = expired
    ? TEXT_SESSION_EXPIRED
    : !online
      ? TEXT_OFFLINE
      : apiDown
        ? TEXT_API_DOWN
        : realtime === "reconnecting"
          ? TEXT_RECONNECTING
          : null;
  if (text === null) return null;
  return (
    <div
      role={expired ? "alert" : "status"}
      className={cn(
        "flex items-center justify-center gap-3 px-4 py-2 text-sm font-medium",
        expired ? "bg-st-red-bg text-st-red-fg" : "bg-st-amber-bg text-st-amber-fg",
      )}
    >
      {text}
      {expired && (
        <Button
          size="sm"
          onClick={() => {
            window.location.reload();
          }}
        >
          Tải lại trang
        </Button>
      )}
      {text === TEXT_RECONNECTING && onRefresh !== undefined && (
        <Button size="sm" variant="outline" className="max-md:h-11" onClick={onRefresh}>
          Tải lại ngay
        </Button>
      )}
    </div>
  );
}
