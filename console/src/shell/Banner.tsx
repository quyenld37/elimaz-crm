// Băng báo của khung, câu chữ theo spec 04 mục 6. Phiên hết hạn che các băng khác: tải lại trang là việc duy nhất
// nhân viên cần làm lúc đó; H24 (mockup ux-2911 nhom-he-thong): thêm nút "Tải lại trang" thay cho chỉ có câu.
// Task 719b: dựng bằng Alert, Button của shadcn (bộ cũ đã xóa); băng mất mạng (trước là OfflineBanner của bộ cũ) gộp vào đây.
import { useEffect, useState } from "react";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { RealtimeState } from "../realtime/client";

export const TEXT_RECONNECTING = "Mất kết nối, đang nối lại";
export const TEXT_SESSION_EXPIRED = "Phiên đã hết hạn. Tải lại trang để đăng nhập lại.";
export const TEXT_RELOAD = "Tải lại trang";
export const TEXT_API_DOWN = "Hệ thống tạm ngừng, đang thử lại";
export const TEXT_OFFLINE = "Mất kết nối, đang nối lại… Các nút lưu tạm khóa, dữ liệu có thể cũ.";

export interface BannerProps {
  /** Trạng thái lớp realtime; null khi chưa nối lần nào. */
  realtime: RealtimeState | null;
  /** /health/live không trả lời. */
  apiDown: boolean;
}

/** Theo sự kiện online/offline của trình duyệt (giá trị đầu là navigator.onLine). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = (e: Event) => {
      setOnline(e.type === "online");
    };
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);
  return online;
}

function Soft({ text }: { text: string }) {
  return (
    <Alert role="status" className="rounded-none border-x-0 border-t-0 bg-st-amber-bg text-st-amber-fg">
      <AlertDescription className="text-current">{text}</AlertDescription>
    </Alert>
  );
}

export function Banner({ realtime, apiDown }: BannerProps) {
  const online = useOnline();
  if (realtime === "session_expired") {
    return (
      <Alert variant="destructive" className="rounded-none border-x-0 border-t-0">
        <AlertDescription>{TEXT_SESSION_EXPIRED}</AlertDescription>
        <AlertAction>
          <Button
            size="sm"
            onClick={() => {
              window.location.reload();
            }}
          >
            {TEXT_RELOAD}
          </Button>
        </AlertAction>
      </Alert>
    );
  }
  if (online && !apiDown && realtime !== "reconnecting") return null;
  return (
    <div>
      {!online && <Soft text={TEXT_OFFLINE} />}
      {apiDown && <Soft text={TEXT_API_DOWN} />}
      {realtime === "reconnecting" && <Soft text={TEXT_RECONNECTING} />}
    </div>
  );
}
