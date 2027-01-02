// Hộp hủy đơn (plan 7a). Chưa gửi hãng: chọn kiểu (Khách hủy, Hết hàng) rồi lý do, hủy ngay, hàng về kho. Đã gửi hãng:
// báo hãng, đơn giữ trạng thái đang có và chờ hãng trả lời.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CircleX, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { cancelOrder, type CancelOrderRequest, type Order } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { KIND_TEXT, REASON_TEXT, STAFF_REASONS, type CancelKind } from "./cancelReasons";
import { TEXT_CONFLICT, failToast } from "./orderActions";
import { ORDER_TOPIC, reloadOrder } from "./orderData";
import { ReasonDialog } from "./ReasonDialog";
import { PERM, isConflict, usePerms } from "../../shared/khung";
import { useCurrentShipment } from "../shipping/useShipment";

const KINDS = (["customer", "out_of_stock"] as const).map((key) => ({ key, text: KIND_TEXT[key] }));

export function CancelOrder({
  o,
  duplicate = false,
  onClose,
}: {
  o: Order;
  /** Hủy vì trùng đơn khác: chọn sẵn lý do, nhắc hỏi khách. */
  duplicate?: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const shipped = o.currentShipmentId !== undefined;
  const { can } = usePerms();
  const shipment = useCurrentShipment(can(PERM.shipmentRead) ? o.currentShipmentId : undefined).data;
  // Hãng chắc chưa nhận: máy chủ vẫn đi đường báo hủy, nhưng hủy xong ngay, không hỏi hãng.
  const unsent = shipment?.createState === "not_sent";
  const ask = shipped && !unsent;
  const [kind, setKind] = useState<CancelKind>("customer");
  const write = useWriteAction((key, { id, ...body }: CancelOrderRequest & { id: string }) =>
    unwrap(cancelOrder({ path: { id }, body, headers: { "Idempotency-Key": key } })),
  );
  return (
    <ReasonDialog
      o={o}
      icon={ask ? Undo2 : CircleX}
      title={ask ? `Báo hãng hủy đơn ${o.code}` : `Hủy đơn ${o.code}`}
      text={ask ? "Gửi yêu cầu hủy vận đơn sang hãng vận chuyển" : "Đơn chưa gửi hãng nên hủy được ngay"}
      next={
        ask
          ? [
              ["Ngay bây giờ", "Đơn giữ trạng thái đang có, có dòng Đã báo hãng hủy"],
              ["Hãng đồng ý", "Đơn bị hủy"],
              ["Hãng từ chối", "Đơn giữ nguyên trạng thái"],
            ]
          : [["Sau khi hủy", "Hàng của đơn trả lại kho để bán tiếp"]]
      }
      confirm={ask ? "Báo hãng hủy" : "Hủy đơn"}
      {...(shipped
        ? {}
        : {
            kinds: KINDS,
            kind,
            onKind: (v: string) => {
              setKind(KINDS.find((k) => k.key === v)?.key ?? "customer");
            },
          })}
      reasons={STAFF_REASONS[shipped ? "customer" : kind].map((key) => ({ key, text: REASON_TEXT[key] }))}
      note={false}
      pick="none"
      {...(duplicate
        ? { start: "duplicate" as const, ask: "Khách có thể đặt nhiều đơn thật. Hỏi khách trước khi hủy." }
        : {})}
      busy={write.pending}
      error={isConflict(write.error) ? TEXT_CONFLICT : write.message}
      onClose={onClose}
      onConfirm={(reason) => {
        if (reason === undefined) return;
        void write.run({ id: o.id, version: o.version ?? 0, reason, ...(shipped ? {} : { kind }) }).then((r) => {
          if (r.ok) {
            void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
            if (ask) toast.info(`Đã báo hãng hủy đơn ${o.code}`, { description: "Đang chờ hãng trả lời." });
            else toast.success(`Đã hủy đơn ${o.code}`);
            onClose();
            return;
          }
          failToast(ask ? `Chưa báo hãng hủy được đơn ${o.code}` : `Chưa hủy được đơn ${o.code}`, r.error);
          if (isConflict(r.error)) reloadOrder(qc, o.id);
        });
      }}
    />
  );
}
