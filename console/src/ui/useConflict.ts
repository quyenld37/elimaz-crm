// Hai người cùng sửa một mục (Task 568): máy chủ trả 409 version_conflict (sửa có `version`, khóa dòng rồi so). Gọi
// `handle(err, …)` trong onError của lệnh sửa: nếu là lỗi này thì hiện hộp "X vừa sửa mục này" và trả true; không phải
// thì trả false để bên gọi báo lỗi như thường. Không tự ghi đè bản mới: người dùng chọn tải bản mới rồi sửa lại.
import { useCallback } from "react";
import { ApiError } from "../app/errors";
import { ask } from "./dialogHost";

export const VERSION_CONFLICT_CODE = "version_conflict";

export function isVersionConflict(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.code === VERSION_CONFLICT_CODE;
}

export interface ConflictOptions {
  /** Tên người vừa sửa, nếu biết. */
  who?: string;
  /** Mục bị sửa, vd. "đơn này" (mặc định "mục này"). */
  what?: string;
  /** Giờ người kia sửa, vd. "14:32". */
  at?: string;
  /** Họ đã đổi gì, vd. "đổi SĐT người nhận và thêm 1 món". */
  summary?: string;
  /** Nút chính: tải bản mới rồi để người dùng sửa lại phần của mình. */
  onReload: () => void | Promise<void>;
  /** Có thì hiện thêm nút "Xem bản mới" (mở bản mới, không mất việc đang làm). */
  onView?: () => void;
}

export function useConflict(): { handle: (err: unknown, o: ConflictOptions) => Promise<boolean> } {
  const handle = useCallback(async (err: unknown, o: ConflictOptions): Promise<boolean> => {
    if (!isVersionConflict(err)) return false;
    const what = o.what ?? "mục này";
    const when = o.at !== undefined ? `Lúc ${o.at}: ` : "";
    const did = o.summary !== undefined ? `${o.summary}. ` : "";
    const pick = await ask({
      title: `${o.who ?? "Có người"} vừa sửa ${what}`,
      body: `${when}${did}Phần bạn sửa chưa lưu.`,
      tone: "info",
      actions: [
        o.onView !== undefined
          ? { value: "view", label: "Xem bản mới", variant: "secondary" }
          : { value: "close", label: "Đóng", variant: "secondary" },
        { value: "reload", label: "Tải bản mới rồi sửa lại", variant: "primary" },
      ],
      focusValue: "reload",
    });
    if (pick === "view") o.onView?.();
    else if (pick === "reload") await o.onReload();
    return true;
  }, []);
  return { handle };
}
