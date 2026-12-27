// Lưu giới hạn xem, dùng chung cho công tắc và hộp Cài đặt nâng cao. Lỗi nào cũng đọc lại bản máy chủ: 409 là người
// khác vừa sửa, mất mạng thì chưa rõ đã lưu chưa.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { getViewLimits, putViewLimits, type ViewLimits } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { failToast, isConflict } from "../../shared/khung";

export const VIEW_KEY = queryKey("identity.view-limits");

export const readViewLimits = () => unwrap(getViewLimits());

const sendLimits = (key: string, body: ViewLimits) =>
  unwrap(putViewLimits({ body, headers: { "Idempotency-Key": key } }));

export function useSaveViewLimits() {
  const qc = useQueryClient();
  const write = useWriteAction(sendLimits);
  const [sent, setSent] = useState<ViewLimits>();

  /** Trả bản đã lưu, hoặc bản mới của máy chủ khi 409 (saved: false). */
  const save = async (body: ViewLimits): Promise<{ saved: boolean; fresh: ViewLimits | undefined }> => {
    setSent(body);
    const r = await write.run(body);
    // Lượt tải đang dở mang bản cũ hơn: bỏ.
    await qc.cancelQueries({ queryKey: VIEW_KEY });
    if (r.ok) {
      qc.setQueryData(VIEW_KEY, r.data);
      toast.success("Lưu cài đặt thành công");
      return { saved: true, fresh: r.data };
    }
    const fresh = await qc.query({ queryKey: VIEW_KEY, queryFn: readViewLimits, staleTime: 0 }).catch(() => undefined);
    if (isConflict(r.error)) {
      toast.warning("Cài đặt vừa được người khác sửa", { description: "Đã tải bản mới, xem lại rồi làm lại." });
    } else failToast("Chưa lưu được cài đặt", r.error);
    return { saved: false, fresh: isConflict(r.error) ? fresh : undefined };
  };

  return { save, busy: write.pending, sending: write.pending ? sent : undefined };
}
