// Khung chung của các hộp xử lý tiền về lệch: giao dịch nào, đơn nào, bấm xong thì chuyện gì xảy ra. Người khác vừa xử lý
// trước thì chỉ còn nút Tải lại.
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Copy, type LucideIcon } from "lucide-react";
import type { Order } from "../../api";
import { useWriteAction, type WriteResult } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { copyCode } from "../../shared/copyCode";
import {
  ErrorBlock,
  LoadingLines,
  Money,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  PopupReload,
  formatDateTime,
  type PopupTone,
} from "../../shared/khung";
import { failToast } from "../don/orderActions";
import { ORDER_TOPIC, useOrder } from "../don/orderData";
import { OrderBrief } from "../don/OrderBrief";
import type { BankTxn } from "./txnApi";
import { isStale, paidLaterWhy, reviewErrorText } from "./reviewRules";
import { TXN_TOPIC } from "./txnRules";

export interface JobProps {
  t: BankTxn;
  /** Mở đơn tại chỗ; không có: người xem không được xem đơn. */
  openOrder: ((id: string) => void) | undefined;
  onClose: () => void;
}

/** Xử lý một giao dịch đổi cả danh sách, số đếm trên tab, trên menu, đơn và khoản phải hoàn. */
export function reloadTxn(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: queryKey(TXN_TOPIC) });
  void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
}

/** Lệnh ghi trên giao dịch: xong thì tải lại, hỏng thì báo đỏ kèm lý do. `why`: câu riêng của lệnh đó. */
export function useTxnWrite<B, R>(
  fn: (key: string, body: B) => Promise<R>,
  failed: string,
  why: (e: unknown) => string | null = () => null,
) {
  const qc = useQueryClient();
  const write = useWriteAction(fn);
  const run = async (body: B): Promise<WriteResult<R>> => {
    const r = await write.run(body);
    if (r.ok) reloadTxn(qc);
    else {
      // Đơn đã thu đủ: dòng đang xem đã cũ, tải lại danh sách ngay.
      if (paidLaterWhy(r.error) !== null) reloadTxn(qc);
      failToast(failed, r.error instanceof DOMException ? r.error : (why(r.error) ?? reviewErrorText(r.error)));
    }
    return r;
  };
  return { run, pending: write.pending, error: write.error };
}

export function TxnPopup({
  t,
  icon,
  tone,
  title,
  text,
  after,
  confirm,
  disabled = false,
  dirty = false,
  write: { pending: busy, error },
  errorText,
  way,
  onClose,
  onConfirm,
  children,
}: {
  t: BankTxn;
  icon: LucideIcon;
  tone?: PopupTone;
  title: string;
  text: string;
  /** Bấm xong thì chuyện gì xảy ra. */
  after: readonly ReactNode[];
  confirm: string;
  disabled?: boolean;
  dirty?: boolean;
  /** Lệnh ghi của hộp; `error` null: chưa lỗi. */
  write: { pending: boolean; error: unknown };
  /** Câu lỗi riêng của lệnh; không có thì dùng câu chung. */
  errorText?: string | null;
  /** Lối khác ngay dưới câu lỗi. */
  way?: ReactNode;
  onClose: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const qc = useQueryClient();
  const conflict = isStale(error, t.reviewReason);
  return (
    <Popup icon={icon} {...(tone && { tone })} title={title} text={text} busy={busy} dirty={dirty} onClose={onClose}>
      <PopupBody>
        <TxnBrief t={t} />
        {children}
        {after.length > 0 && (
          <div className="flex flex-col gap-1 rounded-lg bg-muted px-3 py-2.5 text-small">
            <span className="font-semibold">Bấm xong</span>
            <ul className="flex list-disc flex-col gap-1 pl-4">
              {after.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </div>
        )}
        {error !== null && <PopupError>{errorText ?? reviewErrorText(error, t.reviewReason)}</PopupError>}
        {way}
        {conflict && (
          <PopupReload
            onReload={() => {
              reloadTxn(qc);
            }}
            onClose={onClose}
          />
        )}
      </PopupBody>
      <PopupFooter
        confirm={confirm}
        icon={icon}
        busy={busy}
        disabled={disabled || conflict}
        onCancel={onClose}
        onConfirm={onConfirm}
      />
    </Popup>
  );
}

function TxnBrief({ t }: { t: BankTxn }) {
  const { payerAccount } = t;
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border px-3 py-2.5">
      <div className="min-w-0">
        <div className="font-semibold break-words">{t.payerName ?? "Ngân hàng không trả tên người chuyển"}</div>
        {payerAccount !== undefined && (
          <div className="flex items-center gap-1 text-small text-foreground-mid tabular-nums">
            Số tài khoản {payerAccount}
            <Button
              variant="ghost"
              size="icon-sm"
              className="-my-1 max-md:size-9"
              aria-label="Chép số tài khoản người chuyển"
              onClick={() => {
                copyCode(payerAccount, "Đã chép số tài khoản");
              }}
            >
              <Copy />
            </Button>
          </div>
        )}
        <div className="line-clamp-2 text-xs break-words text-foreground-mid">{t.content}</div>
      </div>
      <div className="shrink-0 text-right">
        <Money value={t.amount} className="text-base font-semibold" />
        {t.occurredAt !== undefined && (
          <div className="text-xs text-foreground-mid tabular-nums">{formatDateTime(t.occurredAt)}</div>
        )}
      </div>
    </div>
  );
}

/** Đơn của giao dịch trong hộp; đang tải, lỗi thì chưa vẽ phần tiền. */
export function OrderPart({ q, children }: { q: ReturnType<typeof useOrder>; children?: (o: Order) => ReactNode }) {
  if (q.data === undefined) {
    return q.isError ? <ErrorBlock error={q.error} what="đơn" onRetry={() => void q.refetch()} /> : <LoadingLines />;
  }
  return (
    <>
      <OrderBrief o={q.data} />
      {children?.(q.data)}
    </>
  );
}

/** Băng vàng: vì sao chưa làm được, hay điều cần biết trước khi bấm. */
export const Warn = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
    {children}
  </p>
);
