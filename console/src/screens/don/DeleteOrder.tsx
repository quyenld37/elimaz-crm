// Hộp xóa đơn (plan 7e): hỏi lại một lần, không hỏi lý do. Đơn đã xóa nằm ở màn Lịch sử sửa xóa.
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Order } from "../../api";
import { ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Popup, PopupBody, PopupError, PopupFooter } from "../../shared/khung";
import { failToast } from "./orderActions";
import { ORDER_TOPIC, reloadOrder } from "./orderData";
import { OrderBrief } from "./OrderBrief";
import { deleteOrder } from "./pendingApi";

// Mã lỗi này chưa có trong openapi.yaml (máy chủ làm ở plan máy chủ), nên câu chữ để ở đây thay vì bảng lỗi chung.
const TEXT_NOT_DELETABLE = "Bạn không thể xóa đơn hàng đang chuyển, thành công hoặc đã chuyển hoàn";
const notDeletable = (e: unknown) => e instanceof ApiError && e.code === "order_not_deletable";

export function DeleteOrder({ o, onDone, onClose }: { o: Order; onDone: () => void; onClose: () => void }) {
  const qc = useQueryClient();
  const write = useWriteAction(deleteOrder);
  const submit = async () => {
    const r = await write.run({ id: o.id, version: o.version ?? 0 });
    if (!r.ok) {
      failToast(`Chưa xóa được đơn ${o.code}`, notDeletable(r.error) ? TEXT_NOT_DELETABLE : r.error);
      // Đơn đã sang trạng thái không xóa được: đọc lại để menu và nhãn đúng.
      if (notDeletable(r.error)) reloadOrder(qc, o.id);
      return;
    }
    toast.success("Xóa thành công");
    onDone();
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
  };
  return (
    <Popup
      icon={Trash2}
      tone="danger"
      title="Bạn có chắc chắn muốn xóa?"
      text={`Đơn ${o.code} sẽ không còn trong danh sách đơn`}
      busy={write.pending}
      onClose={onClose}
    >
      <PopupBody>
        <OrderBrief o={o} />
        {write.error !== null && (
          <PopupError>{notDeletable(write.error) ? TEXT_NOT_DELETABLE : write.message}</PopupError>
        )}
      </PopupBody>
      <PopupFooter
        confirm="Xóa"
        icon={Trash2}
        danger
        busy={write.pending}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
