// Dòng giao dịch của màn Xác nhận thanh toán: bảng trên máy tính, thẻ trên điện thoại. Bấm dòng có đơn là mở đơn.
import type { ReactNode } from "react";
import {
  CodeLink,
  Money,
  StatusBadge,
  formatDateTime,
  menuTable,
  type ColumnSpec,
  type LaterColumn,
} from "../../shared/khung";
import type { BankTxn } from "./txnApi";
import { ReviewActions } from "./ReviewActions";
import type { ReviewAct } from "./reviewRules";
import { confirmedByText, expectedText, reasonText, refundLeftText, rowTone } from "./txnRules";

export type TxnColumnId = "order" | "payer" | "code" | "account" | "at" | "content" | "amount" | "confirmed" | "reason";

const BASE: readonly ColumnSpec<TxnColumnId>[] = [
  { id: "order", label: "ID đơn hàng", width: 124, locked: true, pin: "start" },
  { id: "payer", label: "Khách chuyển khoản", width: 156 },
  { id: "code", label: "Mã giao dịch", width: 140 },
  { id: "account", label: "Số tài khoản", width: 120 },
  { id: "at", label: "Ngày giao dịch", width: 128 },
  { id: "content", label: "Nội dung giao dịch", width: 168, flex: true, locked: true },
  { id: "amount", label: "Số tiền", width: 140, locked: true },
];
const CONFIRMED = { id: "confirmed", label: "Người xác nhận", width: 176 } as const;
export const TXN_COLUMNS: readonly ColumnSpec<TxnColumnId>[] = [...BASE, CONFIRMED];
/** Tab Cần xử lý: thêm Vì sao; chưa ai xác nhận dòng nào nên cột đó ẩn sẵn, vẫn bật lại được. */
export const REVIEW_COLUMNS: readonly ColumnSpec<TxnColumnId>[] = [
  // Nhường chỗ cho cột có nút.
  ...BASE.map((c) => (c.id === "content" ? { ...c, width: 136 } : c)),
  { ...CONFIRMED, optional: true },
  { id: "reason", label: "Vì sao", width: 256, locked: true },
];
export const TXN_LATER: readonly LaterColumn<TxnColumnId>[] = [{ after: "at", label: "Cửa hàng" }];

export interface RowProps {
  open: (t: BankTxn) => void;
  /** Không có: người xem không được xem đơn. */
  openOrder: ((id: string) => void) | undefined;
  /** Chỉ có ở tab Cần xử lý. */
  onAct: ((t: BankTxn, act: ReviewAct) => void) | undefined;
}

const None = ({ text = "Không có" }: { text?: string }) => <span className="text-muted-foreground">{text}</span>;

function OrderCode({ t, openOrder }: { t: BankTxn; openOrder: RowProps["openOrder"] }) {
  const { orderId, orderCode } = t;
  if (orderCode === undefined) return <None text={t.state === "review" ? "Chưa khớp đơn" : "Không có"} />;
  if (orderId === undefined || openOrder === undefined) return <span className="font-semibold">{orderCode}</span>;
  return (
    <CodeLink
      code={orderCode}
      onOpen={() => {
        openOrder(orderId);
      }}
    />
  );
}

function Reason({ t }: { t: BankTxn }) {
  if (t.reviewReason === undefined) return null;
  const left = refundLeftText(t);
  return (
    <>
      <StatusBadge hue={rowTone(t)?.hue ?? "gray"}>{reasonText(t.reviewReason, t.orderCancelled)}</StatusBadge>
      {left !== null && <div className="text-xs text-foreground-mid tabular-nums">{left}</div>}
    </>
  );
}

function Amount({ t }: { t: BankTxn }) {
  const expected = expectedText(t);
  return (
    <>
      <Money value={t.amount} className="font-semibold" />
      {expected !== null && <div className="text-xs text-foreground-mid">{expected}</div>}
    </>
  );
}

function Confirmed({ t }: { t: BankTxn }) {
  const by = confirmedByText(t);
  const tone = rowTone(t);
  return (
    <>
      {by !== null && <div className="break-words">{by}</div>}
      {tone !== null && <StatusBadge hue={tone.hue}>{tone.text}</StatusBadge>}
    </>
  );
}

/** Giờ tiền về; lượt chưa có tiền thì hạn thanh toán. */
const When = ({ t }: { t: BankTxn }) =>
  t.occurredAt !== undefined ? (
    formatDateTime(t.occurredAt)
  ) : t.expiresAt !== undefined ? (
    <span className="text-foreground-mid">Hạn {formatDateTime(t.expiresAt)}</span>
  ) : (
    <None />
  );

function cell(id: TxnColumnId, t: BankTxn, row: RowProps): ReactNode {
  switch (id) {
    case "order":
      return <OrderCode t={t} openOrder={row.openOrder} />;
    case "payer":
      return t.payerName === undefined ? <None /> : <span className="line-clamp-2 break-words">{t.payerName}</span>;
    case "code":
      return t.providerTxnId === undefined ? <None /> : <span className="break-all">{t.providerTxnId}</span>;
    case "account":
      return t.payerAccount === undefined ? <None /> : <span className="break-all">{t.payerAccount}</span>;
    case "at":
      return <When t={t} />;
    case "content":
      return <span className="line-clamp-2 break-words">{t.content ?? ""}</span>;
    case "amount":
      return <Amount t={t} />;
    case "confirmed":
      return <Confirmed t={t} />;
    case "reason":
      return (
        <>
          <Reason t={t} />
          {row.onAct !== undefined && <ReviewActions t={t} onAct={row.onAct} />}
        </>
      );
  }
}

function PhoneRow({ t, open, openOrder, onAct }: RowProps & { t: BankTxn }) {
  return (
    <li
      className="flex flex-col gap-1.5 p-3"
      onClick={(e) => {
        if (e.target instanceof Element && e.currentTarget.contains(e.target)) open(t);
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <OrderCode t={t} openOrder={openOrder} />
          <span className="block text-xs text-foreground-mid tabular-nums">
            <When t={t} />
          </span>
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <Amount t={t} />
        </span>
      </div>
      {t.payerName !== undefined && <div className="line-clamp-2 break-words">{t.payerName}</div>}
      <div className="text-xs break-words text-foreground-mid tabular-nums">
        {[t.content, t.providerTxnId, t.payerAccount].filter((x) => x !== undefined && x !== "").join(" · ")}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {t.state === "review" ? <Reason t={t} /> : <Confirmed t={t} />}
      </div>
      {onAct !== undefined && <ReviewActions t={t} onAct={onAct} />}
    </li>
  );
}

export const TxnRows = menuTable<TxnColumnId, BankTxn, RowProps>({
  align: (id) => (id === "amount" ? "text-right" : id === "confirmed" || id === "reason" ? "pl-4" : ""),
  cell,
  item: (t, row) => <PhoneRow t={t} {...row} />,
});
