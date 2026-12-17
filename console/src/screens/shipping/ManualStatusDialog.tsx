// Hộp "Cập nhật trạng thái" của vận đơn nhập mã tay / tự giao (kế hoạch M3 Task 134; mockup
// docs/mockups/m3/don-van-chuyen.html trạng thái G; HV16, VC14, Task 106). Trạng thái mới, lúc (giờ Việt Nam), tiền hãng
// đã thu (chỉ khi Thành công), lý do bắt buộc → setShipmentManualStatus kèm version của vận đơn đang xem (409 thì đọc
// lại). "Đã hoàn về kho" không chọn ở đây: chỉ khi kho bấm nhận hàng hoàn. Máy chủ kiểm đường đi của trạng thái.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { setShipmentManualStatus, type SetShipmentManualStatusRequest, type Shipment } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { reloadOrder } from "../don/orderData";
import { parseMoney } from "../products/editRules";
import { DateTimeInput, FormDialog, Input, Select, Label } from "../../ui";
import { DialogNotes } from "./dialogParts";
import { MANUAL_TARGETS, STATUS_TEXT, fromVnLocal, toVnLocal, type ManualTarget } from "./shipmentRules";
import { shipmentKey } from "./useShipment";

const moneyText = new Intl.NumberFormat("vi-VN");

interface Body {
  id: string;
  req: SetShipmentManualStatusRequest;
}

export function ManualStatusDialog({ s, onClose }: { s: Shipment; onClose: () => void }) {
  const qc = useQueryClient();
  const targets = MANUAL_TARGETS.filter((t) => t !== s.status);
  const [to, setTo] = useState<ManualTarget>(targets[0] ?? "delivered");
  // Giờ mở hộp: mặc định của ô "Lúc" và mốc chặn giờ tương lai (cho lệch một phút; máy chủ vẫn kiểm).
  const [openedAt] = useState(() => Date.now());
  const [at, setAt] = useState(() => toVnLocal(openedAt));
  const [cod, setCod] = useState(() => moneyText.format(s.codAmount));
  const [reason, setReason] = useState("");
  const write = useWriteAction((key, b: Body) =>
    unwrap(setShipmentManualStatus({ path: { id: b.id }, body: b.req, headers: { "Idempotency-Key": key } })),
  );
  const iso = fromVnLocal(at);
  const codValue = cod.trim() === "" ? null : parseMoney(cod);
  const r = reason.trim();
  const why =
    iso === null
      ? "Nhập lúc đổi trạng thái"
      : Date.parse(iso) > openedAt + 60_000
        ? "Lúc đổi trạng thái không được ở tương lai"
        : to === "delivered" && cod.trim() !== "" && codValue === null
          ? "Tiền hãng đã thu chưa đúng dạng"
          : r === ""
            ? "Ghi lý do"
            : null;
  const submit = async () => {
    if (iso === null) return;
    const res = await write.run({
      id: s.id,
      req: {
        to,
        at: iso,
        reason: r,
        ...(to === "delivered" && codValue !== null ? { codCollected: codValue } : {}),
        ...(s.version === undefined ? {} : { version: s.version }),
      },
    });
    if (!res.ok) {
      if (res.error instanceof ApiError && res.error.code === "version_conflict") {
        void qc.invalidateQueries({ queryKey: shipmentKey(s.id) });
      }
      return;
    }
    qc.setQueryData(shipmentKey(s.id), res.data);
    void qc.invalidateQueries({ queryKey: shipmentKey(s.id) });
    reloadOrder(qc, res.data.orderId);
    onClose();
  };
  return (
    <FormDialog
      open
      title="Cập nhật trạng thái"
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel="Lưu"
      cancelLabel="Đóng"
      submitDisabledReason={why ?? undefined}
      busy={write.pending}
    >
      <Select
        label="Trạng thái mới"
        required
        value={to}
        onChange={(v) => {
          const t = targets.find((x) => x === v);
          if (t !== undefined) setTo(t);
        }}
        options={targets.map((t) => ({ value: t, label: STATUS_TEXT[t] }))}
      />
      <Label className="field">
        <span>Lúc *</span>
        <DateTimeInput className="input num" value={at} onChange={setAt} />
      </Label>
      {to === "delivered" && (
        <Label className="field">
          <span>Tiền hãng đã thu</span>
          <Input
            className="input num"
            inputMode="numeric"
            value={cod}
            onChange={(e) => {
              setCod(e.target.value);
            }}
          />
          <span className="hint">Chỉ khi chọn Thành công</span>
        </Label>
      )}
      <Label className="field">
        <span>Lý do *</span>
        <Input
          className="input"
          maxLength={1000}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
          }}
        />
      </Label>
      <p className="hint">&quot;Đã hoàn về kho&quot; không chọn ở đây: chỉ khi kho bấm nhận hàng hoàn.</p>
      <DialogNotes why={null} message={write.message} />
    </FormDialog>
  );
}
