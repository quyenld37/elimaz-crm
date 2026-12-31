// Chuyển thiếu, khách không mua nữa: hủy đơn bằng lệnh hủy đang có, rồi đưa tiền đã nhận sang Cần hoàn khách. Hai lệnh, nên
// hủy xong mà lệnh sau hỏng thì bấm lại chỉ làm nốt phần hoàn tiền.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CircleX } from "lucide-react";
import { cancelOrder, type CancelOrderRequest, type Order } from "../../api";
import { unwrap } from "../../app/errors";
import { useAbortOnUnmount, useWriteAction } from "../../app/idempotency";
import { formatMoney, isConflict } from "../../shared/khung";
import { REASON_TEXT, STAFF_REASONS } from "../don/cancelReasons";
import { TEXT_CONFLICT, failToast } from "../don/orderActions";
import { useOrder } from "../don/orderData";
import { ReasonDialog } from "../don/ReasonDialog";
import { resolveBankTransaction, type BankTxn } from "./txnApi";
import { RefundDialog, refundToast } from "./ResolveDialog";
import { isRefundNotOpen, orderPaid, reviewErrorText } from "./reviewRules";
import { OrderPart, TxnPopup, Warn, reloadTxn, type JobProps } from "./TxnPopup";

const TRIES = 5;
const WAIT_MS = 2_000;

export function CancelRefundDialog(p: JobProps) {
  const q = useOrder(p.t.orderId ?? "");
  // Giữ bản đơn lúc mở: hủy xong đơn đổi trạng thái mà hộp vẫn phải làm nốt phần hoàn tiền.
  const [opened, setOpened] = useState<Order>();
  if (opened === undefined && q.data !== undefined) setOpened(q.data);
  // Đơn đã hủy sẵn (quá hạn, hay lần trước mới xong một nửa): chỉ còn phần hoàn tiền.
  if (opened?.label === "cancelled") return <RefundDialog {...p} />;
  // Đơn vừa thu đủ ở chỗ khác (khách chuyển nốt): không hủy đơn theo một dòng đã cũ.
  const paid = q.data !== undefined && orderPaid(q.data);
  if (opened !== undefined && opened.currentShipmentId === undefined && !paid) {
    // Đơn vừa đổi ở chỗ khác thì lấy version mới; đơn đã hủy (do chính hộp này) thì không cần nữa.
    return <CancelForm {...p} o={q.data === undefined || q.data.label === "cancelled" ? opened : q.data} />;
  }
  return (
    <TxnPopup
      t={p.t}
      icon={CircleX}
      tone="danger"
      title={`Hoàn tiền và hủy đơn ${p.t.orderCode ?? ""}`}
      text="Khách không mua nữa"
      after={[]}
      confirm="Hủy đơn"
      disabled
      write={{ pending: false, error: null }}
      onClose={p.onClose}
      onConfirm={p.onClose}
    >
      <OrderPart q={q}>
        {() => (
          <Warn>
            {paid
              ? "Đơn đã thu đủ tiền, giao dịch này không còn cần xử lý. Đóng hộp rồi tải lại danh sách."
              : "Đơn đã gửi hãng. Mở đơn, báo hãng hủy trước, rồi quay lại hoàn tiền."}
          </Warn>
        )}
      </OrderPart>
    </TxnPopup>
  );
}

function CancelForm({ t, o, openOrder, onClose }: JobProps & { o: Order }) {
  const qc = useQueryClient();
  const abort = useAbortOnUnmount();
  const [busy, setBusy] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancel = useWriteAction((key, { id, ...body }: CancelOrderRequest & { id: string }) =>
    unwrap(cancelOrder({ path: { id }, body, headers: { "Idempotency-Key": key } })),
  );
  const resolve = useWriteAction(resolveBankTransaction);

  /** Câu lỗi; xong cả hai lệnh thì là giao dịch máy chủ trả về. */
  const work = async (reason: CancelOrderRequest["reason"]): Promise<string | BankTxn> => {
    if (!cancelled) {
      const c = await cancel.run({ id: o.id, version: o.version ?? 0, kind: "customer", reason });
      if (!c.ok) return isConflict(c.error) ? TEXT_CONFLICT : reviewErrorText(c.error);
      setCancelled(true);
    }
    for (let i = 1; ; i++) {
      const r = await resolve.run({ id: t.id, version: t.version, resolution: "refund_opened" });
      if (r.ok) return r.data;
      if (!isRefundNotOpen(r.error) || i === TRIES) return `Đơn đã hủy. ${reviewErrorText(r.error, t.reviewReason)}`;
      await new Promise((done) => setTimeout(done, WAIT_MS));
      if (abort.current.signal.aborted) return "";
    }
  };
  const submit = async (reason: CancelOrderRequest["reason"]) => {
    setBusy(true);
    setError(null);
    const done = await work(reason);
    reloadTxn(qc);
    if (abort.current.signal.aborted) return;
    setBusy(false);
    if (typeof done !== "string") {
      refundToast({ t, openOrder }, done);
      onClose();
      return;
    }
    setError(done);
    failToast(`Chưa làm xong đơn ${o.code}`, done);
  };
  return (
    <ReasonDialog
      o={o}
      icon={CircleX}
      title={`Hoàn tiền và hủy đơn ${o.code}`}
      text="Khách không mua nữa, trả lại tiền đã chuyển"
      next={[
        ["Đơn", "Bị hủy, hàng trả lại kho để bán tiếp"],
        [
          "Tiền đã nhận",
          `${formatMoney(o.prepaidTotal ?? t.amount)} nằm ở Cần hoàn khách. Chuyển khoản tay rồi bấm Đã trả khách`,
        ],
        ["Giao dịch", "Rời tab Cần xử lý"],
      ]}
      confirm={cancelled ? "Làm nốt phần hoàn tiền" : "Hủy đơn và hoàn tiền"}
      reasons={STAFF_REASONS.customer.map((key) => ({ key, text: REASON_TEXT[key] }))}
      note={false}
      pick="none"
      busy={busy}
      error={error}
      onClose={onClose}
      onConfirm={(reason) => {
        if (reason !== undefined) void submit(reason);
      }}
    />
  );
}
