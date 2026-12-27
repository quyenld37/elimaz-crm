// Một lần ghi của Cài đặt CTV: 409 hay không còn đúng trạng thái thì tải bản mới, nơi gọi giữ phần đang nhập.
import { useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { failToast, isConflict } from "../../../shared/khung";

function textOf(e: unknown): string | undefined {
  if (isConflict(e))
    return "Người khác vừa sửa mục này. Đã tải bản mới, phần bạn nhập vẫn còn. Xem lại rồi bấm lần nữa.";
  // Câu chung của mã này nói về đơn.
  if (e instanceof ApiError && e.code === "invalid_transition") return "Mục này vừa đổi trạng thái. Đã tải bản mới.";
  return undefined;
}

/** `once`: popup đóng sau khi ghi, cú bấm thứ hai còn trúng nút không được gửi thêm. */
export function useSettingsWrite<T>(
  send: (key: string, body: T) => Promise<unknown>,
  text: { done: string; failed: string },
  once = true,
) {
  const qc = useQueryClient();
  const write = useWriteAction(send);
  const finished = useRef(false);
  const run = async (body: T): Promise<boolean> => {
    if (finished.current) return false;
    const r = await write.run(body);
    if (r.ok) {
      finished.current = once;
      toast.success(text.done);
      void qc.invalidateQueries({ queryKey: queryKey("affiliate") });
      return true;
    }
    failToast(text.failed, textOf(r.error) ?? r.error);
    const status = r.error instanceof ApiError ? r.error.status : 0;
    if (status === 409 || status === 422 || status === 404)
      await qc.invalidateQueries({ queryKey: queryKey("affiliate") });
    return false;
  };
  return {
    run,
    busy: write.pending,
    message: textOf(write.error) ?? write.message,
    reset: () => {
      write.reset();
    },
  };
}
