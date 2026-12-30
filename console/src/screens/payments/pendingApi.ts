// Chỗ các màn thanh toán trực tuyến cần mà API chưa có (docs/plan/ky-thuat/thanh-toan-truc-tuyen-man-hinh.md; máy chủ
// làm ở TT-3 đến TT-8). Nối API thì dùng client sinh rồi xóa tệp này. Đường và thân dưới đây là ĐỀ XUẤT, chưa có trong
// openapi.yaml; bộ giả: console/qa/fakeThanhToan.ts. Tên hàm trùng operationId của plan máy chủ. Lệnh ghi nhận khóa
// chống ghi trùng ở tham số đầu; mã đối tượng và version nằm trong body (useWriteAction nhớ khóa theo body).
import type { ListOrdersData, OrderPage } from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";
import { read, send } from "../../shared/paymentSettings";

// Cài đặt, tài khoản nhà cung cấp và quyền tạm: màn Cài đặt cũng cần nên để ở shared (lint cấm nhập giữa hai màn).
export {
  PERM_PAYMENT_SETTINGS_TEMP,
  checkPaymentAccount,
  getPaymentSettings,
  putPaymentAccountCredentials,
  putPaymentSettings,
  savePaymentAccount,
  type PaySettings,
  type PaymentAccountInput,
} from "../../shared/paymentSettings";

/**
 * Màn đơn đang chạy thật chỉ hỏi lượt thanh toán ở `npm run dev:gia`: máy chủ thật chưa có các đường này, hỏi là lỗi. Nối
 * API thì bỏ.
 */
export const PAY_DEMO = import.meta.env.MODE === "gia";

export interface PayAttempt {
  id: string;
  origin: "web_checkout" | "order_link";
  amount: number;
  transferCode: string;
  qrPayload: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  status: "pending" | "paid" | "expired" | "cancelled";
  expiresAt: string;
  paidAt?: string;
  /** Mã giao dịch ngân hàng, tài khoản người chuyển: có khi đã nhận tiền và nhà cung cấp trả về. */
  providerTxnId?: string;
  payerAccount?: string;
  linkUrl?: string;
  serverNow: string;
  version: number;
}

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

const id = (v: string) => encodeURIComponent(v);
const orderUrl = (orderId: string) => `/api/v1/orders/${id(orderId)}`;
const txnUrl = (txnId: string) => `/api/v1/bank-transactions/${id(txnId)}`;

// ---- Lượt thanh toán của đơn (TT-4, TT-6, TT-8).

export const getOrderPaymentAttempt = async (orderId: string) =>
  (await read<{ attempt: PayAttempt | null }>(`${orderUrl(orderId)}/payment-attempt`)).attempt;

/** Lượt mới nhất của nhiều đơn, cho dòng danh sách; đơn không có lượt thì vắng. */
export const listOrderPaymentAttempts = async (orderIds: readonly string[]) =>
  (
    await read<{ items: { orderId: string; attempt: PayAttempt }[] }>("/api/v1/orders/payment-attempts", {
      ids: orderIds.join(","),
    })
  ).items;

/** Đơn đang chờ khách chuyển khoản: listOrders với nhãn awaiting_payment, nhãn này chưa có trong hợp đồng. */
export const listAwaitingOrders = (query: NonNullable<ListOrdersData["query"]>) =>
  unwrap(client.get<{ 200: OrderPage }>({ url: "/api/v1/orders", query: { ...query, label: ["awaiting_payment"] } }));

export const recheckOrderPayment = async (key: string, orderId: string) =>
  (await send<{ attempt: PayAttempt | null }>("post", `${orderUrl(orderId)}/payment-recheck`, key, {})).attempt;

/** version: của đơn, như mọi lệnh trên đơn. */
export const switchOrderToCOD = async (key: string, b: { orderId: string; version: number }): Promise<void> => {
  await send("post", `${orderUrl(b.orderId)}/payment-to-cod`, key, { version: b.version });
};

export const createOrderPaymentLink = (key: string, orderId: string) =>
  send<PayAttempt>("post", `${orderUrl(orderId)}/payment-link`, key, {});

export const cancelOrderPaymentLink = async (key: string, b: { orderId: string; version: number }): Promise<void> => {
  await send("post", `${orderUrl(b.orderId)}/payment-link/cancel`, key, { version: b.version });
};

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
  send<{ added: number; skipped: number }>("post", "/api/v1/bank-transactions/pull", key, b);

export const exportBankTransactions = (q: TxnQuery) =>
  unwrap(client.get<{ 200: Blob }>({ url: "/api/v1/bank-transactions/export", query: { ...q }, parseAs: "blob" }));

export const attachBankTransaction = (key: string, b: { id: string; orderId: string; version: number }) =>
  send<BankTxn>("post", `${txnUrl(b.id)}/attach`, key, { orderId: b.orderId, version: b.version });

export const restoreOrderFromTransaction = (key: string, b: { id: string; version: number }) =>
  send<BankTxn>("post", `${txnUrl(b.id)}/restore-order`, key, { version: b.version });

export const resolveBankTransaction = (
  key: string,
  { id: txnId, ...body }: { id: string; resolution: Resolution; note?: string; version: number },
) => send<BankTxn>("post", `${txnUrl(txnId)}/resolve`, key, body);

export const convertRemainderToCOD = (key: string, b: { id: string; version: number }) =>
  send<BankTxn>("post", `${txnUrl(b.id)}/convert-to-cod`, key, { version: b.version });
