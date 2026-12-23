// Hộp hủy đơn. Chưa gửi hãng: hủy ngay, hàng về kho. Đã gửi hãng: báo hãng, chờ hãng trả lời.
import { useQueryClient } from "@tanstack/react-query";
import { CircleX, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { cancelOrder, type CancelOrderRequest, type Order } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { CANCEL_REASON_TEXT, STAFF_CANCEL_REASONS } from "./labels";
import { TEXT_CONFLICT, failToast } from "./orderActions";
import { ORDER_TOPIC, reloadOrder } from "./orderData";
import { ReasonDialog } from "./ReasonDialog";
import { isConflict } from "../../shared/khung";

const REASONS = STAFF_CANCEL_REASONS.map((key) => ({ key, text: CANCEL_REASON_TEXT[key] }));

export function CancelOrder({ o, onClose }: { o: Order; onClose: () => void }) {
  const qc = useQueryClient();
  const shipped = o.currentShipmentId !== undefined;
  const write = useWriteAction((key, b: { id: string; req: CancelOrderRequest }) =>
    unwrap(cancelOrder({ path: { id: b.id }, body: b.req, headers: { "Idempotency-Key": key } })),
  );
  return (
    <ReasonDialog
      o={o}
      icon={shipped ? Undo2 : CircleX}
      title={shipped ? `Báo hãng hủy đơn ${o.code}` : `Hủy đơn ${o.code}`}
      text={shipped ? "Gửi yêu cầu hủy vận đơn sang hãng vận chuyển" : "Đơn chưa gửi hãng nên hủy được ngay"}
      next={
        shipped
          ? [
              ["Ngay bây giờ", "Đơn sang Đang yêu cầu hủy"],
              ["Hãng đồng ý", "Đơn bị hủy"],
              ["Hãng từ chối", "Đơn về trạng thái cũ"],
            ]
          : [["Sau khi hủy", "Hàng của đơn trả lại kho để bán tiếp"]]
      }
      confirm={shipped ? "Báo hãng hủy" : "Hủy đơn"}
      reasons={REASONS}
      busy={write.pending}
      error={isConflict(write.error) ? TEXT_CONFLICT : write.message}
      onClose={onClose}
      onConfirm={(reason, note) => {
        if (reason === undefined) return;
        const req = { version: o.version ?? 0, reason, ...(note === "" ? {} : { note }) };
        void write.run({ id: o.id, req }).then((r) => {
          if (r.ok) {
            void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
            if (shipped) toast.info(`Đã báo hãng hủy đơn ${o.code}`, { description: "Đang chờ hãng trả lời." });
            else toast.success(`Đã hủy đơn ${o.code}`);
            onClose();
            return;
          }
          failToast(shipped ? `Chưa báo hãng hủy được đơn ${o.code}` : `Chưa hủy được đơn ${o.code}`, r.error);
          if (isConflict(r.error)) reloadOrder(qc, o.id);
        });
      }}
    />
  );
}
