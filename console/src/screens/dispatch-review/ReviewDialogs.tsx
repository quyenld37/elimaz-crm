// Hộp "Gửi…" và "Hủy đơn" của màn Cần duyệt trước khi gửi (Task 583, mockup docs/mockups/tu-gui-hang/can-duyet.html).
// Gửi = createShipment (đường gửi hãng có sẵn: quyền fulfillment.ship, khóa chống trùng, 409 khi đơn đã có vận đơn);
// Hủy = cancelOrder (gửi version đang xem; 409 version_conflict hiện câu báo, không tự gửi lại).
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { cancelOrder, createShipment, listOrderShippingAccounts, type DispatchReviewItem } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { FormDialog, Notice, Select, TextField, toast } from "../../ui";
import { ORDER_TOPIC } from "../don/orderData";
import { CANCEL_REASON_TEXT, STAFF_CANCEL_REASONS, type StaffCancelReason } from "../don/labels";
import { ACCOUNT_TOPIC } from "../shipping/useShipment";

const REVIEW_PREFIX = [ORDER_TOPIC, "dispatch-review"];

/** Máy chủ báo 409 (đơn đã có vận đơn, đã hủy, đã đổi version): danh sách đang xem đã cũ nên đọc lại để đơn biến mất. */
function reloadOn409(qc: QueryClient, error: unknown) {
  if (error instanceof ApiError && error.status === 409) void qc.invalidateQueries({ queryKey: REVIEW_PREFIX });
}

/** Các lý do chặn (không kể cảnh báo) để nhắc lại trong hộp. */
export function blockReasons(it: DispatchReviewItem) {
  return it.reasons.filter((r) => r.status !== "warn");
}

function ReasonList({ it }: { it: DispatchReviewItem }) {
  return (
    <ul className="small">
      {blockReasons(it).map((r) => (
        <li key={r.code}>{`${r.code}: ${r.reason}`}</li>
      ))}
    </ul>
  );
}

export function SendDialog({ item, onClose }: { item: DispatchReviewItem; onClose: () => void }) {
  const qc = useQueryClient();
  const accounts = useQuery({
    queryKey: queryKey(ACCOUNT_TOPIC, "for-order", item.orderId),
    queryFn: () => unwrap(listOrderShippingAccounts({ path: { id: item.orderId } })),
  });
  const usable = (accounts.data?.items ?? []).filter((a) => a.status === "active");
  const fallback = usable.find((a) => a.carrierKey === item.carrierKey) ?? usable[0];
  const [picked, setPicked] = useState("");
  const account = picked === "" ? (fallback?.id ?? "") : picked;
  const write = useWriteAction((key, b: { orderId: string; accountId: string }) =>
    unwrap(
      createShipment({
        path: { id: b.orderId },
        body: { carrierAccountId: b.accountId },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const noAccount = accounts.isSuccess && usable.length === 0;
  const disabledReason = accounts.isPending
    ? "Đang tải tài khoản hãng"
    : noAccount
      ? "Không có tài khoản hãng dùng được cho đơn này"
      : account === ""
        ? "Chọn tài khoản hãng"
        : undefined;
  async function submit() {
    const r = await write.run({ orderId: item.orderId, accountId: account });
    if (!r.ok) {
      reloadOn409(qc, r.error);
      return;
    }
    void qc.invalidateQueries({ queryKey: REVIEW_PREFIX });
    toast(`Đã gửi đơn ${item.orderCode} sang hãng`);
    onClose();
  }
  return (
    <FormDialog
      open
      onClose={onClose}
      title={`Gửi đơn ${item.orderCode} dù bị chặn?`}
      onSubmit={() => void submit()}
      submitLabel="Gửi hãng"
      cancelLabel="Quay lại"
      submitDisabledReason={disabledReason}
      busy={write.pending}
    >
      <Notice tone="warn" title="Bộ luật chặn đơn này vì:">
        <ReasonList it={item} />
      </Notice>
      {accounts.isError && <Notice tone="err">Không tải được tài khoản hãng. Đóng hộp rồi thử lại.</Notice>}
      <Select
        label="Tài khoản hãng"
        value={account}
        onChange={setPicked}
        options={usable.map((a) => ({ value: a.id, label: a.name }))}
        disabled={write.pending}
      />
      {write.message !== null && <Notice tone="err">{write.message}</Notice>}
    </FormDialog>
  );
}

export function CancelDialog({ item, onClose }: { item: DispatchReviewItem; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState<StaffCancelReason>("customer_changed_mind");
  const [note, setNote] = useState("");
  const write = useWriteAction(
    (key, b: { orderId: string; version: number; reason: StaffCancelReason; note: string }) =>
      unwrap(
        cancelOrder({
          path: { id: b.orderId },
          body: { version: b.version, reason: b.reason, ...(b.note === "" ? {} : { note: b.note }) },
          headers: { "Idempotency-Key": key },
        }),
      ),
  );
  async function submit() {
    const r = await write.run({ orderId: item.orderId, version: item.orderVersion, reason, note: note.trim() });
    if (!r.ok) {
      reloadOn409(qc, r.error);
      return;
    }
    void qc.invalidateQueries({ queryKey: REVIEW_PREFIX });
    toast(`Đã hủy đơn ${item.orderCode}`);
    onClose();
  }
  return (
    <FormDialog
      open
      onClose={onClose}
      title={`Hủy đơn ${item.orderCode}?`}
      onSubmit={() => void submit()}
      submitLabel="Hủy đơn"
      submitVariant="danger"
      cancelLabel="Quay lại"
      busy={write.pending}
      dirty={note !== ""}
    >
      <p className="small muted">Hàng giữ cho đơn được trả về kho. Không hoàn tác.</p>
      <Select
        label="Lý do hủy"
        value={reason}
        onChange={(v) => {
          const r = STAFF_CANCEL_REASONS.find((x) => x === v);
          if (r !== undefined) setReason(r);
        }}
        options={STAFF_CANCEL_REASONS.map((r) => ({ value: r, label: CANCEL_REASON_TEXT[r] }))}
        disabled={write.pending}
      />
      <TextField label="Ghi chú (không bắt buộc)" value={note} onChange={setNote} disabled={write.pending} />
      {write.message !== null && <Notice tone="err">{write.message}</Notice>}
    </FormDialog>
  );
}
