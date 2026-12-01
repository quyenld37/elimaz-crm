// Hộp "Khách hủy — yêu cầu hoàn" (Task 622, kế hoạch M3 CS-30/11-1 mục h): khách hủy khi hãng đã lấy hàng (không hủy
// được nữa) → yêu cầu hãng hoàn hàng về shop (requestShipmentReturn, lệnh chạy nền). Hãng nhận: vận đơn đi tiếp tới khi
// hãng báo hoàn, kho nhận hàng hoàn như thường; hãng không nhận: việc ở "Cần xem". Máy chủ kiểm quyền, trạng thái.
// Task 630: hãng không có API cho việc này (returnByMessage, như SPX) → CRM không gọi hãng, ghi "Chờ hoàn" và nhắc nhắn
// nhóm chung với hãng; lý do (tùy chọn) được chép vào tin nhắn.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { requestShipmentReturn, type Order, type Shipment } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { reloadOrder } from "../don/orderData";
import { FormDialog, TextField } from "../../ui";
import { shipmentCarrier } from "./CancelDialog";
import { DialogNotes } from "./dialogParts";
import { shipmentKey } from "./useShipment";

/** Lý do tối đa 200 ký tự (ShipmentReturnRequestBody.reason). */
const REASON_MAX = 200;

/** Hộp xác nhận yêu cầu hoàn vận đơn s của đơn o. */
export function ReturnRequestDialog({ s, order: o, onClose }: { s: Shipment; order: Order; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const write = useWriteAction((key, p: { id: string; reason: string }) =>
    unwrap(
      requestShipmentReturn({
        path: { id: p.id },
        headers: { "Idempotency-Key": key },
        ...(p.reason === "" ? {} : { body: { reason: p.reason } }),
      }),
    ),
  );
  const carrier = shipmentCarrier(s);
  const byMessage = s.returnByMessage === true;
  const submit = async () => {
    const res = await write.run({ id: s.id, reason: byMessage ? reason.trim() : "" });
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
      submitLabel={byMessage ? "Ghi chờ hoàn" : "Gửi yêu cầu hoàn"}
      submitVariant="danger"
      cancelLabel="Đóng"
      busy={write.pending}
    >
      {byMessage ? (
        <p className="small">
          {`${carrier} không nhận yêu cầu hoàn qua API: CRM ghi vận đơn "Chờ hoàn" và nhắc bạn nhắn nhóm chung với ${carrier} (có sẵn nội dung tin để chép). Nhắn xong bấm "Đã nhắn ${carrier}" trên thẻ vận đơn.`}
        </p>
      ) : (
        <p className="small">{`CRM gửi yêu cầu hoàn hàng về shop cho ${carrier}. Hãng có thể tính phí hoàn.`}</p>
      )}
      <p className="small">
        {byMessage
          ? "Vận đơn đi tiếp tới khi hãng báo hoàn; đơn chỉ đóng khi hàng về kho (nhận hàng hoàn như thường)."
          : 'Hãng nhận thì vận đơn đi tiếp tới khi hãng báo hoàn; đơn chỉ đóng khi hàng về kho (nhận hàng hoàn như thường). Hãng không nhận thì việc hiện ở "Cần xem" kèm mã lỗi của hãng.'}
      </p>
      {byMessage && (
        <TextField
          label="Lý do khách hủy"
          hint="Không bắt buộc; được chép vào tin gửi hãng"
          value={reason}
          onChange={setReason}
          maxLength={REASON_MAX}
        />
      )}
      <DialogNotes why={null} message={write.message} />
    </FormDialog>
  );
}
