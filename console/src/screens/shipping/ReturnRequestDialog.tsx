// Hộp "Khách hủy — yêu cầu hoàn" (Task 622, kế hoạch M3 CS-30/11-1 mục h): khách hủy khi hãng đã lấy hàng (không hủy
// được nữa) → yêu cầu hãng hoàn hàng về shop (requestShipmentReturn, lệnh chạy nền). Hãng nhận: vận đơn đi tiếp tới khi
// hãng báo hoàn, kho nhận hàng hoàn như thường; hãng không nhận: việc ở "Cần xem". Máy chủ kiểm quyền, trạng thái.
import { useQueryClient } from "@tanstack/react-query";
import { requestShipmentReturn, type Order, type Shipment } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { reloadOrder } from "../don/orderData";
import { FormDialog } from "../../ui";
import { shipmentCarrier } from "./CancelDialog";
import { DialogNotes } from "./dialogParts";
import { shipmentKey } from "./useShipment";

/** Hộp xác nhận yêu cầu hoàn vận đơn s của đơn o. */
export function ReturnRequestDialog({ s, order: o, onClose }: { s: Shipment; order: Order; onClose: () => void }) {
  const qc = useQueryClient();
  const write = useWriteAction((key, id: string) =>
    unwrap(requestShipmentReturn({ path: { id }, headers: { "Idempotency-Key": key } })),
  );
  const carrier = shipmentCarrier(s);
  const submit = async () => {
    const res = await write.run(s.id);
    if (!res.ok) return;
    qc.setQueryData(shipmentKey(s.id), res.data);
    void qc.invalidateQueries({ queryKey: shipmentKey(s.id) });
    reloadOrder(qc, o.id);
    onClose();
  };
  return (
    <FormDialog
      open
      title={`Khách hủy — yêu cầu hoàn ${s.trackingCode ?? s.code}`}
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel="Gửi yêu cầu hoàn"
      submitVariant="danger"
      cancelLabel="Đóng"
      busy={write.pending}
    >
      <p className="small">{`CRM gửi yêu cầu hoàn hàng về shop cho ${carrier}. Hãng có thể tính phí hoàn.`}</p>
      <p className="small">
        Hãng nhận thì vận đơn đi tiếp tới khi hãng báo hoàn; đơn chỉ đóng khi hàng về kho (nhận hàng hoàn như thường).
        Hãng không nhận thì việc hiện ở &quot;Cần xem&quot; kèm mã lỗi của hãng.
      </p>
      <DialogNotes why={null} message={write.message} />
    </FormDialog>
  );
}
