// Lượt chuyển khoản QR trong khối Thu người nhận của chi tiết đơn (plan việc 2): mã, số tiền, hạn, tình trạng; đơn web đang
// chờ thì có Kiểm tra lại và Chuyển sang COD.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Copy, HandCoins, Link2, Lock, RefreshCw, TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { toast } from "sonner";
import type { Order } from "../../api";
import { errorMessage } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { copyCode } from "../../shared/copyCode";
import {
  ErrorBlock,
  LoadingLines,
  LockedItems,
  Money,
  PERM,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  StatusBadge,
  formatDateTime,
  formatMoney,
  isConflict,
  usePerms,
  vnToday,
} from "../../shared/khung";
import { TEXT_CONFLICT, failToast } from "../don/orderActions";
import { ORDER_TOPIC } from "../don/orderData";
import { OrderBrief } from "../don/OrderBrief";
import type { MenuItem } from "../don/orderMenu";
import { useOrderAttempt } from "./attemptData";
import { isJustReceived, isLiveLink, leftText, payErrorText } from "./attemptRules";
import { Line } from "./PayLine";
import { PAY_DEMO, listBankTransactions, recheckOrderPayment, switchOrderToCOD, type PayAttempt } from "./pendingApi";
import { reviewLink } from "./reviewRules";
import { TXN_TOPIC } from "./txnRules";

const BTN = "h-9 max-md:h-11 max-md:flex-1";

export function PayAttemptBlock({ o }: { o: Order }) {
  return (
    <>
      <ReviewNote o={o} />
      <Attempt o={o} />
    </>
  );
}

/** Đơn có tiền về lệch chưa ai xử lý: dẫn tới đúng dòng đó. Chỉ người ghi được tiền mới đọc được giao dịch. */
function ReviewNote({ o }: { o: Order }) {
  const { can } = usePerms();
  const today = vnToday(new Date(useNow()));
  const q = useQuery({
    queryKey: queryKey(TXN_TOPIC, "order", o.id),
    enabled: PAY_DEMO && can(PERM.paymentRecord),
    queryFn: () => listBankTransactions({ tab: "review", orderCode: o.code }),
  });
  const mine = q.data?.items.filter((t) => t.orderId === o.id) ?? [];
  const oldest = mine.at(-1);
  if (oldest === undefined) return null;
  return (
    <Link
      to={reviewLink(o.code, oldest.occurredAt, today)}
      className="flex items-center gap-2 self-start text-small font-medium text-primary-strong hover:underline max-md:min-h-11"
    >
      <TriangleAlert className="size-4 shrink-0 text-st-amber-fg" aria-hidden />
      Có tiền cần xử lý
    </Link>
  );
}

function Attempt({ o }: { o: Order }) {
  const now = useNow();
  const q = useOrderAttempt(o.id);
  if (q.isLoading) return <LoadingLines />;
  if (q.data === undefined) {
    return q.isError ? <ErrorBlock error={q.error} what="lượt chuyển khoản" onRetry={() => void q.refetch()} /> : null;
  }
  const a = q.data;
  // Đơn đổi số tiền phải thu thì link cũ tự hủy: nhắc để nhân viên gửi khách link mới.
  if (a?.status === "cancelled" && a.origin === "order_link" && o.codAmount > 0 && a.amount !== o.codAmount) {
    return (
      <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
        Link thanh toán {formatMoney(a.amount)} đã hủy, đơn nay thu {formatMoney(o.codAmount)}. Cần thì tạo link mới gửi
        khách.
      </p>
    );
  }
  // Đã bỏ lượt (chuyển sang COD, hủy đơn, hủy link): khách trả theo Thu người nhận ở trên.
  if (a === null || a.status === "cancelled") return null;
  return (
    <div className="flex flex-col gap-3">
      <Separator />
      <dl className="flex flex-col gap-2">
        <Line k="Phương thức">Chuyển khoản QR</Line>
        <Line k="Mã chuyển khoản">
          <span className="font-semibold break-all">{a.transferCode}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="-my-1 max-md:size-9"
            aria-label="Chép mã chuyển khoản"
            onClick={() => {
              copyCode(a.transferCode);
            }}
          >
            <Copy />
          </Button>
        </Line>
        <Line k="Số tiền">
          <Money value={a.amount} />
        </Line>
        <Line k="Hạn">{formatDateTime(a.expiresAt)}</Line>
        <Line k="Tình trạng">
          {a.status === "pending" && <StatusBadge hue="amber">Chờ, {leftText(a, now, q.dataUpdatedAt)}</StatusBadge>}
          {a.status === "paid" && <StatusBadge hue="green">Đã nhận</StatusBadge>}
          {a.status === "expired" && <StatusBadge hue="gray">Quá hạn</StatusBadge>}
        </Line>
        {a.status === "paid" && (
          <>
            {a.paidAt !== undefined && <Line k="Giờ nhận">{formatDateTime(a.paidAt)}</Line>}
            {a.providerTxnId !== undefined && <Line k="Mã giao dịch">{a.providerTxnId}</Line>}
            {a.payerAccount !== undefined && <Line k="Tài khoản người chuyển">{a.payerAccount}</Line>}
          </>
        )}
      </dl>
      {a.status === "pending" && <Waiting o={o} a={a} />}
    </div>
  );
}

/** Nút Tạo link thanh toán của chi tiết đơn, cùng điều kiện với mục trong menu. */
export function PayLinkButton({ o, item, onOpen }: { o: Order; item: MenuItem; onOpen: () => void }) {
  const now = useNow();
  const q = useOrderAttempt(o.id);
  const live = q.data !== undefined && isLiveLink(q.data, now, q.dataUpdatedAt);
  const off = item.act === undefined;
  return (
    <div className="flex flex-col items-start gap-1">
      <Button variant="outline" className="h-9 max-md:h-11 max-md:w-full" disabled={off} onClick={onOpen}>
        {off ? <Lock /> : <Link2 />} {live ? "Xem link thanh toán" : item.text}
      </Button>
      {item.why !== undefined && <span className="text-xs text-muted-foreground">{item.why}</span>}
    </div>
  );
}

function Waiting({ o, a }: { o: Order; a: PayAttempt }) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const [asking, setAsking] = useState(false);
  const recheck = useWriteAction((key, b: { orderId: string }) => recheckOrderPayment(key, b.orderId));
  const reload = () => void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
  const check = async () => {
    const r = await recheck.run({ orderId: o.id });
    if (!r.ok) {
      failToast("Chưa kiểm tra được", payErrorText(r.error));
      return;
    }
    reload();
    if (r.data?.status === "paid") toast.success(`Đã nhận ${formatMoney(r.data.amount)} chuyển khoản`);
    else if (r.data?.status === "pending")
      toast.info("Chưa thấy tiền về", { description: "Khách vừa chuyển thì chờ một phút rồi kiểm tra lại." });
    else toast.warning("Lượt chuyển khoản này đã đóng");
  };
  const edit = o.readOnly !== true && can(PERM.orderUpdate);
  return (
    <>
      {edit && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className={BTN} disabled={recheck.pending} onClick={() => void check()}>
            {recheck.pending ? <Spinner /> : <RefreshCw />} Kiểm tra lại
          </Button>
          {a.origin === "web_checkout" && (
            <Button
              variant="outline"
              className={BTN}
              disabled={recheck.pending}
              onClick={() => {
                setAsking(true);
              }}
            >
              <HandCoins /> Chuyển sang COD
            </Button>
          )}
        </div>
      )}
      <LockedItems items={["Gia hạn thanh toán"]} />
      {asking && (
        <ToCod
          o={o}
          onReload={reload}
          onClose={() => {
            setAsking(false);
          }}
        />
      )}
    </>
  );
}

function ToCod({ o, onReload, onClose }: { o: Order; onReload: () => void; onClose: () => void }) {
  const write = useWriteAction(switchOrderToCOD);
  const submit = async () => {
    const r = await write.run({ orderId: o.id, version: o.version ?? 0 });
    if (r.ok) {
      toast.success(`Đơn ${o.code} đã chuyển sang COD`);
    } else if (isJustReceived(r.error)) {
      toast.info("Khách vừa chuyển khoản", { description: `Đơn ${o.code} không chuyển sang COD.` });
    } else {
      failToast(`Chưa chuyển được đơn ${o.code} sang COD`, payErrorText(r.error));
      if (isConflict(r.error)) onReload();
      return;
    }
    onReload();
    onClose();
  };
  return (
    <Popup
      icon={HandCoins}
      tone="warning"
      title={`Chuyển đơn ${o.code} sang COD`}
      text="Khách không chuyển khoản nữa, trả tiền khi nhận hàng"
      busy={write.pending}
      onClose={onClose}
    >
      <PopupBody>
        <OrderBrief o={o} />
        <p>
          Mã QR của đơn thôi nhận tiền. Đơn về tab Xác nhận, thu khách{" "}
          <Money value={o.codAmount} className="font-semibold" /> khi giao.
        </p>
        {write.error !== null && !isJustReceived(write.error) && (
          <PopupError>{isConflict(write.error) ? TEXT_CONFLICT : errorMessage(write.error)}</PopupError>
        )}
      </PopupBody>
      <PopupFooter
        confirm="Chuyển sang COD"
        icon={HandCoins}
        busy={write.pending}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
