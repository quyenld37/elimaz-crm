// Hộp xử lý việc "Cần xem": "Đã xử lý · DH…" đòi ghi cách xử lý (resolveShipmentAnomaly; 409 với hủy tay/không rõ đã hủy
// → hiện câu lỗi, xử lý ở đơn) và "Đã tạo"/"Chưa tạo" của loại "Không rõ đã tạo" (resolveShipmentCreate; "Đã tạo" đòi mã
// hãng). Sau khi ghi tải lại mọi danh sách (đóng anomaly không phát shipment.changed, Task 111). Dựng bằng FormDialog
// của src/ui (Task 571).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { resolveShipmentAnomaly, resolveShipmentCreate, type ShipmentReviewItem } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../shared";
import { FormDialog, Notice, TextField } from "../../ui";
import { headers, reloadOps } from "./opsData";

/** Ô ghi chú bắt buộc của hộp xử lý, kèm câu lỗi của lần ghi vừa rồi. */
function NoteField({
  label,
  text,
  setText,
  message,
}: {
  label: string;
  text: string;
  setText: (v: string) => void;
  message: string | null;
}) {
  return (
    <>
      <TextField label={label} required multiline maxLength={1000} value={text} onChange={setText} />
      {message !== null && <Notice tone="err">{message}</Notice>}
    </>
  );
}

export function ResolveAnomalyDialog({ item, onClose }: { item: ShipmentReviewItem; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const write = useWriteAction((key, resolution: string) =>
    unwrap(resolveShipmentAnomaly({ path: { id: item.anomalyId }, body: { resolution }, headers: headers(key) })),
  );
  const why = text.trim() === "" ? "Ghi cách đã xử lý" : undefined;
  const submit = async () => {
    const r = await write.run(text.trim());
    reloadOps(qc);
    if (r.ok) onClose();
  };
  return (
    <FormDialog
      open
      onClose={onClose}
      title={`Đã xử lý · ${item.orderCode}`}
      submitLabel="Lưu"
      submitDisabledReason={why}
      busy={write.pending}
      dirty={text !== ""}
      onSubmit={() => void submit()}
    >
      <NoteField label="Đã làm gì" text={text} setText={setText} message={write.message} />
    </FormDialog>
  );
}

interface CreateReq {
  result: "created" | "not_created";
  trackingCode?: string;
  reason: string;
}

export function ResolveCreateDialog(props: {
  item: ShipmentReviewItem;
  result: "created" | "not_created";
  onClose: () => void;
}) {
  const { item, result, onClose } = props;
  const qc = useQueryClient();
  const [code, setCode] = useState("");
  const [text, setText] = useState("");
  const write = useWriteAction((key, b: CreateReq) =>
    unwrap(resolveShipmentCreate({ path: { id: item.shipmentId }, body: b, headers: headers(key) })),
  );
  const why =
    result === "created" && code.trim() === ""
      ? "Nhập mã vận đơn của hãng"
      : text.trim() === ""
        ? "Ghi đã kiểm ở đâu"
        : undefined;
  const submit = async () => {
    const body: CreateReq = { result, reason: text.trim() };
    if (result === "created") body.trackingCode = code.trim();
    const r = await write.run(body);
    reloadOps(qc);
    if (r.ok) onClose();
  };
  return (
    <FormDialog
      open
      onClose={onClose}
      title={`${result === "created" ? "Hãng đã tạo" : "Hãng chưa tạo"} · ${item.orderCode}`}
      submitLabel={result === "created" ? "Ghi đã tạo" : "Ghi chưa tạo, gửi lại"}
      submitDisabledReason={why}
      busy={write.pending}
      dirty={code !== "" || text !== ""}
      onSubmit={() => void submit()}
    >
      {result === "created" && (
        <TextField label="Mã vận đơn của hãng" required maxLength={64} value={code} onChange={setCode} />
      )}
      <NoteField label="Đã kiểm ở đâu" text={text} setText={setText} message={write.message} />
    </FormDialog>
  );
}
