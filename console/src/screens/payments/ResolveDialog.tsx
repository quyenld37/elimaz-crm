// Các hộp xử lý một giao dịch lệch (plan việc 5): hoàn tiền khách, chờ khách chuyển thêm, thu phần còn lại bằng COD, đóng
// giao dịch không thuộc đơn nào. CRM không tự chuyển tiền: hoàn tiền là đưa khoản đó cho người ghi hoàn làm tiếp.
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Check, Clock, CopyX, HandCoins, PlusCircle, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { listRefundObligations, type Order } from "../../api";
import { unwrap } from "../../app/errors";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { Money, PERM, formatDateTime, formatMoney, usePerms } from "../../shared/khung";
import { useOrder } from "../don/orderData";
import { DEBT_REFRESH, debtKey } from "../don/RefundDebt";
import { remaining } from "../don/refundRules";
import { useOrderAttempt } from "./attemptData";
import { Line } from "./PayLine";
import { convertRemainderToCOD, recordBankTransaction, resolveBankTransaction, type BankTxn } from "./txnApi";
import { NOTE_MAX, paidLaterWhy, refundDoneText, validateNote } from "./reviewRules";
import { OrderPart, TxnPopup, Warn, useTxnWrite, type JobProps } from "./TxnPopup";

const LEAVES = "Dòng này rời tab Cần xử lý, vẫn xem được ở Tất cả thanh toán";

/** Báo xong một khoản hoàn, kèm đường mở đơn để ghi đã trả. `done`: giao dịch máy chủ trả về. */
export function refundToast({ t, openOrder }: Pick<JobProps, "t" | "openOrder">, done: BankTxn) {
  const paid = refundDoneText(done);
  if (paid !== null) {
    toast.success(paid);
    return;
  }
  const { orderId } = t;
  toast.success(`Khoản hoàn của đơn ${t.orderCode ?? ""} nằm ở Cần hoàn khách`, {
    description: "Chuyển khoản cho khách rồi bấm Đã trả khách.",
    ...(orderId !== undefined && openOrder !== undefined
      ? {
          action: {
            label: "Mở đơn",
            onClick: () => {
              openOrder(orderId);
            },
          },
        }
      : {}),
  });
}

/** Khoản phải hoàn máy đã mở cho đơn; `excess`: chỉ là phần khách chuyển thừa. */
export function RefundDialog({ t, openOrder, onClose, excess = false }: JobProps & { excess?: boolean }) {
  const { can } = usePerms();
  const orderId = t.orderId ?? "";
  const debts = useQuery({
    queryKey: debtKey("order", orderId),
    enabled: can(PERM.refundRead) && orderId !== "",
    refetchInterval: DEBT_REFRESH,
    queryFn: () => unwrap(listRefundObligations({ query: { orderId, status: "open", limit: 100 } })),
  });
  const write = useTxnWrite(resolveBankTransaction, "Chưa ghi được khoản hoàn", paidLaterWhy);
  const owed = debts.data?.items.reduce((n, d) => n + remaining(d), 0);
  const submit = async () => {
    const r = await write.run({ id: t.id, version: t.version, resolution: "refund_opened" });
    if (!r.ok) return;
    refundToast({ t, openOrder }, r.data);
    onClose();
  };
  return (
    <TxnPopup
      t={t}
      icon={Undo2}
      tone="warning"
      title={excess ? `Khoản phải hoàn của đơn ${t.orderCode ?? ""}` : `Hoàn tiền khách, đơn ${t.orderCode ?? ""}`}
      text={excess ? "Khách chuyển nhiều hơn tiền đơn" : "Tiền này không dùng cho đơn, trả lại khách"}
      after={[
        "Khoản hoàn nằm ở Đơn hàng, mục Cần hoàn khách. CRM không tự chuyển tiền",
        "Chuyển khoản cho khách xong thì bấm Đã trả khách ở khoản đó",
        ...(t.reviewReason === "order_shipped" ? ["Đơn vẫn giao, thu hộ không đổi"] : []),
        LEAVES,
      ]}
      confirm={excess ? "Chuyển sang Cần hoàn khách" : "Hoàn tiền khách"}
      write={write}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      {owed !== undefined && owed > 0 && (
        <dl>
          <Line k="Cần hoàn khách">
            <Money value={owed} className="text-base font-bold text-destructive" />
          </Line>
        </dl>
      )}
    </TxnPopup>
  );
}

/** Chuyển thiếu: đơn giữ nguyên, khách chuyển nốt theo mã QR cũ. */
export function WaitDialog({ t, onClose }: JobProps) {
  const q = useOrder(t.orderId ?? "");
  const attempt = useOrderAttempt(t.orderId ?? "").data;
  const write = useTxnWrite(resolveBankTransaction, "Chưa ghi được", paidLaterWhy);
  const closed = q.data?.label === "cancelled";
  const submit = async () => {
    const r = await write.run({ id: t.id, version: t.version, resolution: "waiting_more" });
    if (!r.ok) return;
    toast.success(`Đơn ${t.orderCode ?? ""} chờ khách chuyển thêm`);
    onClose();
  };
  return (
    <TxnPopup
      t={t}
      icon={Clock}
      title={`Chờ khách chuyển thêm, đơn ${t.orderCode ?? ""}`}
      text="Nhắc khách chuyển nốt phần còn thiếu"
      after={
        attempt?.status === "pending"
          ? [
              `Đơn vẫn giữ hàng tới ${formatDateTime(attempt.expiresAt)}`,
              "Khách chuyển đủ thì đơn tự thành đã trả đủ",
              "Quá hạn mà chưa đủ thì đơn bị hủy, tiền đã nhận nằm ở Cần hoàn khách",
              LEAVES,
            ]
          : [LEAVES]
      }
      confirm="Chờ khách chuyển thêm"
      disabled={q.data === undefined || attempt === undefined || closed}
      write={write}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <ShortOrder q={q}>
        {(o) => (
          <>
            <dl>
              <Line k="Khách còn thiếu">
                <Money value={o.codAmount} className="text-base font-bold" />
              </Line>
            </dl>
            {attempt !== undefined && attempt?.status !== "pending" && (
              <Warn>Đơn không còn mã QR đang nhận tiền. Khách chuyển thêm thì tiền lại vào Cần xử lý.</Warn>
            )}
          </>
        )}
      </ShortOrder>
    </TxnPopup>
  );
}

/** Đơn chuyển thiếu; đã hủy thì chỉ còn đường hoàn tiền. */
const ShortOrder = ({ q, children }: { q: ReturnType<typeof useOrder>; children: (o: Order) => ReactNode }) => (
  <OrderPart q={q}>
    {(o) =>
      o.label === "cancelled" ? (
        <Warn>Đơn đã hủy. Chọn Hoàn tiền khách và hủy đơn để trả lại tiền đã nhận.</Warn>
      ) : (
        children(o)
      )
    }
  </OrderPart>
);

/** Chuyển thiếu: phần còn lại thu khi giao. */
export function RestToCodDialog({ t, onClose }: JobProps) {
  const q = useOrder(t.orderId ?? "");
  const write = useTxnWrite(convertRemainderToCOD, "Chưa chuyển được sang COD", paidLaterWhy);
  const closed = q.data?.label === "cancelled";
  const submit = async () => {
    const r = await write.run({ id: t.id, version: t.version });
    if (!r.ok) return;
    toast.success(`Đơn ${t.orderCode ?? ""} thu phần còn lại khi giao`);
    onClose();
  };
  return (
    <TxnPopup
      t={t}
      icon={HandCoins}
      title={`Chuyển phần còn lại sang COD, đơn ${t.orderCode ?? ""}`}
      text="Khách trả nốt khi nhận hàng"
      after={["Mã QR của đơn thôi nhận tiền", "Đơn hết chờ chuyển khoản, xác nhận và gửi hãng được", LEAVES]}
      confirm="Chuyển sang COD"
      disabled={q.data === undefined || closed}
      write={write}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <ShortOrder q={q}>
        {(o) => (
          <dl className="flex flex-col gap-2">
            <Line k="Đã trả">
              <Money value={o.prepaidTotal ?? 0} />
            </Line>
            <Line k="Thu khi giao">
              <Money value={o.codAmount} className="text-base font-bold" />
            </Line>
          </dl>
        )}
      </ShortOrder>
    </TxnPopup>
  );
}

const BY_HAND = {
  refunded_manually: {
    icon: Undo2,
    title: "Đã hoàn tay",
    text: "Bấm sau khi đã chuyển khoản trả lại khách. CRM không tự chuyển tiền.",
    placeholder: "VD: Đã chuyển trả 14:20, khách xác nhận",
    first: "Giao dịch ghi là đã hoàn, kèm ghi chú và tên bạn",
    done: "Đã ghi hoàn tay",
  },
  not_order_money: {
    icon: X,
    title: "Không phải tiền đơn hàng",
    text: "Tiền vào không liên quan tới đơn nào",
    placeholder: "VD: Tiền hoàn từ nhà cung cấp",
    first: "Giao dịch đóng lại, không gắn vào đơn nào",
    done: "Đã đóng giao dịch",
  },
} as const;

/** Giao dịch không khớp đơn nào: đóng tay, bắt buộc ghi chú. */
export function NoteDialog({ t, onClose, resolution }: JobProps & { resolution: keyof typeof BY_HAND }) {
  const { icon, title, text, placeholder, first, done } = BY_HAND[resolution];
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const write = useTxnWrite(resolveBankTransaction, "Chưa ghi được");
  const problem = validateNote(resolution, note);
  const shown = tried ? problem : undefined;
  const submit = async () => {
    setTried(true);
    if (problem !== undefined) return;
    const r = await write.run({ id: t.id, version: t.version, resolution, note: note.trim() });
    if (!r.ok) return;
    toast.success(`${done}, ${formatMoney(t.amount)}`);
    onClose();
  };
  return (
    <TxnPopup
      t={t}
      icon={icon}
      tone="warning"
      title={title}
      text={text}
      after={[first, LEAVES]}
      confirm={title}
      dirty={note.trim() !== ""}
      write={write}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <Field className="gap-2" data-invalid={shown !== undefined}>
        <FieldLabel htmlFor="ghi-chu-giao-dich">Ghi chú</FieldLabel>
        <Textarea
          id="ghi-chu-giao-dich"
          placeholder={placeholder}
          rows={2}
          maxLength={NOTE_MAX}
          disabled={write.pending}
          aria-invalid={shown !== undefined}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
        {shown !== undefined && <FieldError>{shown}</FieldError>}
      </Field>
    </TxnPopup>
  );
}

/**
 * Trả theo mã chuyển khoản cũ, hay tiền về lúc đơn đã hủy rồi đơn được mở lại: tiền đã ghi vào đơn lúc về, dòng chỉ để báo.
 * Đóng dòng, không đổi tiền.
 */
export function AckDialog({ t, onClose }: JobProps) {
  const reopened = t.reviewReason === "order_cancelled";
  const write = useTxnWrite(resolveBankTransaction, "Chưa đóng được dòng");
  const submit = async () => {
    const r = await write.run({ id: t.id, version: t.version, resolution: "acknowledged" });
    if (!r.ok) return;
    toast.success("Đã đóng dòng");
    onClose();
  };
  return (
    <TxnPopup
      t={t}
      icon={Check}
      title={reopened ? `Đơn ${t.orderCode ?? ""} đã được mở lại` : `Khách trả theo mã cũ, đơn ${t.orderCode ?? ""}`}
      text={
        reopened
          ? "Tiền về lúc đơn đã hủy, sau đó đơn được mở lại"
          : "Khách chuyển theo mã chuyển khoản đã được thay bằng mã mới"
      }
      after={["Tiền này đã nằm trong đơn từ lúc về, bấm xong tiền của đơn không đổi", LEAVES]}
      confirm="Đã xem, đóng dòng"
      write={write}
      onClose={onClose}
      onConfirm={() => void submit()}
    />
  );
}

const TWIN_WHY =
  "Ngân hàng báo hai lần cùng số tiền, cùng mã chuyển khoản qua hai đường. CRM chưa chắc đây là khoản thứ hai nên chưa ghi tiền này vào đơn nào. Xem sao kê ngân hàng rồi chọn.";

/** Nghi trùng, nhân viên xác nhận là khoản trùng: đóng dòng, không ghi tiền. */
export function DuplicateDialog({ t, onClose }: JobProps) {
  const write = useTxnWrite(resolveBankTransaction, "Chưa đóng được dòng");
  const submit = async () => {
    const r = await write.run({ id: t.id, version: t.version, resolution: "duplicate" });
    if (!r.ok) return;
    toast.success(`Đã bỏ qua khoản trùng ${formatMoney(t.amount)}`);
    onClose();
  };
  return (
    <TxnPopup
      t={t}
      icon={CopyX}
      tone="warning"
      title="Là khoản trùng, bỏ qua"
      text="Sao kê chỉ có một lần chuyển với số tiền này"
      after={["Tiền này không ghi vào đơn nào", LEAVES]}
      confirm="Là khoản trùng, bỏ qua"
      write={write}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <Warn>{TWIN_WHY}</Warn>
    </TxnPopup>
  );
}

/** Nghi trùng, nhân viên xác nhận khách chuyển hai lần thật: ghi tiền vào đơn theo mã chuyển khoản của dòng. */
export function SeparateDialog({ t, onClose }: JobProps) {
  const write = useTxnWrite(recordBankTransaction, "Chưa ghi được tiền vào đơn");
  const submit = async () => {
    const r = await write.run({ id: t.id, version: t.version });
    if (!r.ok) return;
    if (r.data.orderCode === undefined) {
      toast.info("Mã chuyển khoản không còn khớp đơn nào", {
        description: "Dòng chuyển sang Không khớp đơn nào, gắn tay vào đơn ở tab Cần xử lý.",
      });
    } else if (r.data.state === "review") {
      toast.success(`Đã ghi ${formatMoney(t.amount)} vào đơn ${r.data.orderCode}`, {
        description: "Số tiền còn lệch với đơn, dòng vẫn ở Cần xử lý.",
      });
    } else {
      toast.success(`Đã ghi ${formatMoney(t.amount)} vào đơn ${r.data.orderCode}`);
    }
    onClose();
  };
  return (
    <TxnPopup
      t={t}
      icon={PlusCircle}
      tone="warning"
      title="Là khoản riêng, ghi vào đơn"
      text="Sao kê có hai lần chuyển riêng với số tiền này"
      after={[
        "Tiền được ghi vào đơn theo mã chuyển khoản trong nội dung, như lúc tiền vừa về",
        "Thừa so với đơn thì máy mở khoản phải hoàn, dòng ở lại Cần xử lý",
        "Hệ thống vừa tự ghi dòng này thì máy chủ từ chối, tiền không ghi hai lần",
      ]}
      confirm="Ghi vào đơn"
      write={write}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <Warn>{TWIN_WHY}</Warn>
    </TxnPopup>
  );
}
