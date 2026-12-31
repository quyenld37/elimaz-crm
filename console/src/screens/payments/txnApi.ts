// Giao dịch ngân hàng của màn Xác nhận thanh toán (TT-6, TT-7), quyền cash.payments.record: gọi máy chủ qua client sinh. Lệnh
// ghi nhận khóa chống ghi trùng ở tham số đầu; mã đối tượng và version nằm trong body (useWriteAction nhớ khóa theo body).
import {
  attachBankTransaction as attach,
  convertRemainderToCod as toCod,
  countBankTransactions as count,
  exportBankTransactions as exportCsv,
  getPaymentConnectionStatus as connection,
  listBankTransactions as list,
  pullBankTransactions as pull,
  recordBankTransaction as record,
  resolveBankTransaction as resolve,
  restoreOrderFromTransaction as restore,
  type BankTransaction,
  type ListBankTransactionsData,
  type PaymentConnectionStatus,
  type ResolveBankTransactionRequest,
} from "../../api";
import { unwrap } from "../../app/errors";

export type BankTxn = BankTransaction;
export type ReviewReason = NonNullable<BankTransaction["reviewReason"]>;
export type Resolution = ResolveBankTransactionRequest["resolution"];
export type PaymentConnectionCause = NonNullable<PaymentConnectionStatus["cause"]>;

/** Bộ lọc của màn; `size` là số dòng một trang. */
export type TxnQuery = Omit<NonNullable<ListBankTransactionsData["query"]>, "tab" | "limit"> & {
  tab: NonNullable<NonNullable<ListBankTransactionsData["query"]>["tab"]>;
  size?: number;
};
type TxnFilter = Omit<TxnQuery, "tab" | "cursor" | "size">;

const key = (k: string) => ({ "Idempotency-Key": k });

/** Ai mở được màn cũng đọc được nên không có số tài khoản hay khóa. */
export const getPaymentConnectionStatus = () => unwrap(connection());

export const listBankTransactions = ({ size, ...q }: TxnQuery) =>
  unwrap(list({ query: { ...q, ...(size === undefined ? {} : { limit: size }) } }));

export const countBankTransactions = (q: TxnFilter) => unwrap(count({ query: q }));

export const pullBankTransactions = (k: string, body: { from: string; to: string }) =>
  unwrap(pull({ body, headers: key(k) }));

/** Tệp CSV theo bộ lọc đang xem. Mỗi lần bấm là một lần xuất mới (máy chủ không lưu lại tệp theo khóa). */
export async function exportBankTransactions(q: TxnFilter & Pick<TxnQuery, "tab">): Promise<Blob> {
  const { csv } = await unwrap(exportCsv({ body: q, headers: key(crypto.randomUUID()) }));
  return new Blob([csv], { type: "text/csv;charset=utf-8" });
}

export const attachBankTransaction = (k: string, b: { id: string; orderId: string; version: number }) =>
  unwrap(attach({ path: { id: b.id }, body: { orderId: b.orderId, version: b.version }, headers: key(k) }));

/** Dòng nghi trùng là khoản riêng: ghi tiền vào đơn theo mã chuyển khoản của dòng. */
export const recordBankTransaction = (k: string, b: { id: string; version: number }) =>
  unwrap(record({ path: { id: b.id }, body: { version: b.version }, headers: key(k) }));

export const restoreOrderFromTransaction = (k: string, b: { id: string; version: number }) =>
  unwrap(restore({ path: { id: b.id }, body: { version: b.version }, headers: key(k) }));

export const resolveBankTransaction = (
  k: string,
  { id, ...body }: { id: string; resolution: Resolution; note?: string; version: number },
) => unwrap(resolve({ path: { id }, body, headers: key(k) }));

export const convertRemainderToCOD = (k: string, b: { id: string; version: number }) =>
  unwrap(toCod({ path: { id: b.id }, body: { version: b.version }, headers: key(k) }));
