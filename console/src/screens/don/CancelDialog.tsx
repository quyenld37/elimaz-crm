// Hộp thoại Hủy đơn (mockup docs/mockups/m2/don-chi-tiet.html trạng thái C; HV18). Đơn chưa gửi hãng: hủy, hàng về
// có thể bán ngay. Đơn đã gửi hãng (có vận đơn hiện hành): máy chủ chuyển "Đang yêu cầu hủy", hàng chưa về kho tới khi
// hãng xác nhận. Gửi version đã đọc; 409 version_conflict hiện câu báo, không tự gửi lại.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { cancelOrder, type CancelOrderRequest, type Order } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button, Dialog, Notice, RadioGroup, Select, TextField } from "../../ui";
import { CANCEL_REASON_TEXT, STAFF_CANCEL_REASONS, type StaffCancelReason } from "./labels";
import { reloadOrder } from "./orderData";

interface CancelBody {
  id: string;
  req: CancelOrderRequest;
}

export function CancelDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const qc = useQueryClient();
  const shipped = order.currentShipmentId !== undefined;
  const [reason, setReason] = useState<StaffCancelReason>("customer_changed_mind");
  const [note, setNote] = useState("");
  const write = useWriteAction((key, b: CancelBody) =>
    unwrap(cancelOrder({ path: { id: b.id }, body: b.req, headers: { "Idempotency-Key": key } })),
  );

  const submit = async () => {
    const n = note.trim();
    const r = await write.run({
      id: order.id,
      req: { version: order.version ?? 0, reason, ...(n === "" ? {} : { note: n }) },
    });
    if (!r.ok) return;
    reloadOrder(qc, order.id);
    onClose();
  };

  const options = STAFF_CANCEL_REASONS.map((r) => ({ value: r, label: CANCEL_REASON_TEXT[r] }));
  const pick = (v: string) => {
    const r = STAFF_CANCEL_REASONS.find((x) => x === v);
    if (r !== undefined) setReason(r);
  };

  return (
    <Dialog
      open
      tone="danger"
      busy={write.pending}
      title={shipped ? `Yêu cầu hủy ${order.code}?` : `Hủy đơn ${order.code}?`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Quay lại</Button>
          <Button
            variant="danger"
            loading={write.pending}
            onClick={() => {
              void submit();
            }}
          >
            {shipped ? "Gửi yêu cầu hủy" : "Hủy đơn"}
          </Button>
        </>
      }
    >
      {shipped && (
        <Notice tone="info">
          Đơn đã gửi hãng. Đơn sẽ thành &quot;Đang yêu cầu hủy&quot;; hàng chưa trả về kho cho tới khi hãng xác nhận
          hủy. Hãng từ chối thì đơn quay lại &quot;Đã xác nhận&quot;.
        </Notice>
      )}
      {shipped ? (
        <Select label="Lý do" value={reason} onChange={pick} options={options} />
      ) : (
        <RadioGroup legend="Lý do hủy" value={reason} onChange={pick} options={options} />
      )}
      <TextField
        label="Ghi chú"
        multiline
        placeholder="Không bắt buộc"
        maxLength={500}
        value={note}
        onChange={setNote}
      />
      {!shipped && (
        <p className="small muted">
          {`Hàng của đơn trả về có thể bán ngay. ${
            order.couponCode === undefined || order.couponCode === ""
              ? "Đơn không dùng mã giảm giá."
              : `Mã ${order.couponCode} được trả lượt nếu mã cho phép.`
          }`}
        </p>
      )}
      {write.message !== null && <Notice tone="err">{write.message}</Notice>}
    </Dialog>
  );
}
