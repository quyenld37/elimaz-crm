import { toast } from "sonner";
import { ApiError, errorMessage } from "../../app/errors";

/** Người khác vừa sửa cùng thứ này: tải bản mới, không ghi đè. */
export const isConflict = (e: unknown) => e instanceof ApiError && e.code === "version_conflict";

/** Người khác vừa sửa mà chưa đọc được bản mới: chữ đang gõ vẫn ở nguyên trong ô. */
export const TEXT_CONFLICT_NOT_LOADED =
  "Người khác vừa sửa, nhưng chưa tải được bản mới. Phần bạn đang gõ còn nguyên, bấm Lưu để thử lại.";

/** Thông báo đỏ khi một việc không thành: việc gì, rồi vì sao. Màn vừa đóng giữa chừng thì không báo. */
export function failToast(title: string, why: unknown) {
  if (why instanceof DOMException && why.name === "AbortError") return;
  toast.error(title, { description: typeof why === "string" ? why : errorMessage(why), duration: 10_000 });
}
