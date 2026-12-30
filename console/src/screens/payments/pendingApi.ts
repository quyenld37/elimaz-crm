// Giao dịch ngân hàng (màn Xác nhận thanh toán, tab Cần xử lý): API chưa có, máy chủ làm ở TT-5 đến TT-7
// (docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Nối API thì dùng client sinh rồi xóa tệp này. Đường và thân dưới
// đây là ĐỀ XUẤT, chưa có trong openapi.yaml; bộ giả: console/qa/fakeGiaoDich.ts. Tên hàm trùng operationId của plan máy
// chủ. Lệnh ghi nhận khóa chống ghi trùng ở tham số đầu; mã đối tượng và version nằm trong body (useWriteAction nhớ khóa
// theo body).
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

/** Phần giao dịch ngân hàng chỉ mở ở `npm run dev:gia`: máy chủ thật chưa có các đường này. Nối API thì bỏ. */
export const PAY_DEMO = import.meta.env.MODE === "gia";

type Query = Readonly<Record<string, string | number | undefined>>;

/** Lệnh đọc; tham số trống thì không gửi. */
const read = <T>(url: string, query: Query = {}) => unwrap(client.get<{ 200: T }>({ url, query }));

/** Lệnh ghi: kèm khóa chống ghi trùng. */
const send = <T>(url: string, key: string, body: unknown) =>
  unwrap(
    client.post<{ 200: T }>({ url, body, headers: { "Content-Type": "application/json", "Idempotency-Key": key } }),
  );

export type ReviewReason = "order_cancelled" | "order_shipped" | "underpaid" | "overpaid" | "unmatched";
export type Resolution = "refund_opened" | "refunded_manually" | "not_order_money" | "waiting_more";

export interface BankTxn {
  id: string;
  attemptId?: string;
  orderId?: string;
  orderCode?: string;
  payerName?: string;
  payerAccount?: string;
  providerTxnId?: string;
  occurredAt?: string;
  content?: string;
  amount: number;
  expected?: number;
  state: "waiting" | "matched" | "review" | "resolved";
  reviewReason?: ReviewReason;
  /** Đơn chuyển thiếu đã quá hạn, bị hủy: máy chủ trả để màn đổi sang Khôi phục đơn. */
  orderCancelled?: boolean;
  resolution?: string;
  confirmedBy?: string;
  expiresAt?: string;
  version: number;
}

export interface TxnQuery {
  tab: "all" | "waiting" | "paid" | "review";
  from?: string;
  to?: string;
  amountFrom?: number;
  amountTo?: number;
  q?: string;
  orderCode?: string;
  account?: string;
  cursor?: string;
  size?: number;
}

const txnUrl = (txnId: string) => `/api/v1/bank-transactions/${encodeURIComponent(txnId)}`;

// ---- Giao dịch ngân hàng (TT-6, TT-7). Quyền cash.payments.record.

/** Kết nối với nhà cung cấp, cho băng đầu màn: ai mở được màn cũng đọc được nên không có số tài khoản hay khóa. */
export interface PaymentConnectionStatus {
  connected: boolean;
  /** Mất kết nối từ lúc nào. */
  since?: string;
  lastTransactionAt?: string;
}

export const getPaymentConnectionStatus = () => read<PaymentConnectionStatus>("/api/v1/payments/connection-status");

export const listBankTransactions = (q: TxnQuery) =>
  read<{ items: BankTxn[]; nextCursor?: string }>("/api/v1/bank-transactions", { ...q });

export const countBankTransactions = (q: Omit<TxnQuery, "tab" | "cursor" | "size">) =>
  read<Record<TxnQuery["tab"], number>>("/api/v1/bank-transactions/counts", { ...q });

export const pullBankTransactions = (key: string, b: { from: string; to: string }) =>
  send<{ added: number; skipped: number }>("/api/v1/bank-transactions/pull", key, b);

export const exportBankTransactions = (q: TxnQuery) =>
  unwrap(client.get<{ 200: Blob }>({ url: "/api/v1/bank-transactions/export", query: { ...q }, parseAs: "blob" }));

export const attachBankTransaction = (key: string, b: { id: string; orderId: string; version: number }) =>
  send<BankTxn>(`${txnUrl(b.id)}/attach`, key, { orderId: b.orderId, version: b.version });

export const restoreOrderFromTransaction = (key: string, b: { id: string; version: number }) =>
  send<BankTxn>(`${txnUrl(b.id)}/restore-order`, key, { version: b.version });

export const resolveBankTransaction = (
  key: string,
  { id: txnId, ...body }: { id: string; resolution: Resolution; note?: string; version: number },
) => send<BankTxn>(`${txnUrl(txnId)}/resolve`, key, body);

export const convertRemainderToCOD = (key: string, b: { id: string; version: number }) =>
  send<BankTxn>(`${txnUrl(b.id)}/convert-to-cod`, key, { version: b.version });
