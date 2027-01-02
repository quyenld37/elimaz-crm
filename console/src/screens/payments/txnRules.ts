// Luật của màn Xác nhận thanh toán (docs/plan/thanh-toan-truc-tuyen.md, việc 4). Bộ lọc nằm trên đường link, trừ chữ tìm
// và số tài khoản người chuyển: đó là dữ liệu cá nhân, không để lại trong lịch sử trình duyệt.
import {
  formatMoney,
  parseMoney,
  parsePeriod,
  periodError,
  presetPeriod,
  type Hue,
  type Period,
} from "../../shared/khung";
import { addDays, daysBetween } from "../../shared/khung/period";
import type { BankTxn, PaymentConnectionCause, ReviewReason, TxnQuery } from "./txnApi";

export const TXN_TOPIC = "bank_transaction.changed";
export const TXN_PATH = "/don/xac-nhan-thanh-toan";

/** `param`: giá trị của `?nhom=`; trống là tab mặc định. */
export const TXN_TABS = [
  { key: "all", param: "", text: "Tất cả thanh toán" },
  { key: "waiting", param: "cho", text: "Chờ thanh toán" },
  { key: "paid", param: "da", text: "Đã thanh toán" },
  { key: "review", param: "can-xu-ly", text: "Cần xử lý" },
] as const satisfies readonly { key: TxnQuery["tab"]; param: string; text: string }[];

export const tabOf = (sp: URLSearchParams): TxnQuery["tab"] =>
  TXN_TABS.find((t) => t.param === (sp.get("nhom") ?? ""))?.key ?? "all";

/** Mặc định 30 ngày như danh sách đơn, để tiền lệch của hôm trước không bị khuất. */
export const periodOf = (sp: URLSearchParams, today: string): Period =>
  sp.has("ky") ? parsePeriod(sp, today) : presetPeriod("30d", today);

const amountOf = (v: string | null) => (v !== null && /^\d{1,12}$/u.test(v) ? Number(v) : undefined);

export function queryOf(sp: URLSearchParams, today: string): TxnQuery {
  const { from, to } = periodOf(sp, today);
  const amountFrom = amountOf(sp.get("tien_tu"));
  const amountTo = amountOf(sp.get("tien_den"));
  const orderCode = (sp.get("ma") ?? "").trim();
  return {
    tab: tabOf(sp),
    from,
    to,
    ...(amountFrom === undefined ? {} : { amountFrom }),
    ...(amountTo === undefined ? {} : { amountTo }),
    ...(orderCode === "" ? {} : { orderCode }),
  };
}

/** Phần lọc dùng để đếm: mọi tab đếm theo cùng bộ lọc. */
export function filterOf(q: TxnQuery): Partial<TxnQuery> {
  const out: Partial<TxnQuery> = { ...q };
  delete out.tab;
  delete out.cursor;
  delete out.size;
  return out;
}

export function amountError(from: string, to: string): string | null {
  const [a, b] = [from, to].map((v) => (v.trim() === "" ? undefined : parseMoney(v)));
  if (a === null || b === null) return "Số tiền chỉ gồm chữ số";
  return a !== undefined && b !== undefined && a > b ? "Số tiền từ phải nhỏ hơn hoặc bằng số tiền đến" : null;
}

/** null: chưa ai xác nhận. Máy tự khớp thì không có tên. */
export const confirmedByText = (t: BankTxn): string | null =>
  t.confirmedBy ?? (t.state === "matched" || t.state === "resolved" ? "Hệ thống" : null);

/** Nhãn của dòng đã đóng. Hệ thống tự đóng (không có người xác nhận) thì nhãn nói rõ vì sao. */
function resolvedText(t: BankTxn): string {
  // Chuyển thiếu rồi đơn đủ tiền: máy chủ tự đóng dòng, không ai bấm.
  if (t.resolution === "paid_later") return "Khách đã chuyển đủ sau đó";
  // Chuyển thiếu rồi đơn gửi hãng: phần còn lại đã là thu hộ của vận đơn. Nhân viên tự bấm chuyển sang COD thì có tên người bấm.
  if (t.resolution === "to_cod" && t.confirmedBy === undefined) return "Phần còn lại thu hộ";
  // Chuyển thừa: phần thừa đã giải quyết xong, đơn vẫn giữ tiền của nó.
  if (t.resolution === "excess_refunded") return "Đã hoàn phần thừa";
  if (t.resolution === "excess_not_due")
    return t.reviewReason === "overpaid" ? "Không phải hoàn phần thừa" : "Không phải hoàn";
  // Tiền đã trả lại khách hết, đơn không giữ.
  if (t.resolution === "refunded") return "Đã hoàn tiền khách";
  return "Đã xử lý";
}

/** Nhãn tình trạng của dòng; dòng đã khớp thì không cần nhãn. */
export function rowTone(t: BankTxn): { hue: Hue; text: string } | null {
  switch (t.state) {
    case "waiting":
      return { hue: "amber", text: "Chờ khách chuyển" };
    case "review":
      return { hue: "red", text: "Cần xử lý" };
    case "resolved":
      return { hue: "gray", text: resolvedText(t) };
    case "matched":
      return null;
  }
}

const REASON_TEXT: Readonly<Record<ReviewReason, string>> = {
  order_cancelled: "Đơn đã hủy hoặc quá hạn",
  underpaid: "Chuyển thiếu",
  overpaid: "Chuyển thừa",
  unmatched: "Không khớp đơn nào",
  order_shipped: "Đơn đã gửi hãng",
  old_code: "Trả theo mã cũ, tiền đã vào đơn",
  possible_duplicate: "Nghi trùng, chưa ghi tiền",
};
export const reasonText = (r: ReviewReason, orderCancelled = false): string =>
  r === "underpaid" && orderCancelled ? "Chuyển thiếu, đơn đã hủy" : REASON_TEXT[r];

/** Tiền về khác số đơn cần thu. */
export const expectedText = (t: BankTxn): string | null =>
  t.expected === undefined || t.expected === t.amount ? null : `Đơn cần ${formatMoney(t.expected)}`;

/** Dòng còn ở Cần xử lý vì phải hoàn khách: số còn phải trả. Trả đủ thì dòng tự đóng. */
export const refundLeftText = (t: BankTxn): string | null =>
  t.refundRemaining === undefined ? null : `Còn phải hoàn ${formatMoney(t.refundRemaining)}`;

// ---- Tải giao dịch từ SePay.
const PULL_DAYS = 31;

export const pullError = (p: { from: string; to: string }, today: string): string | null =>
  periodError(p, today) ??
  (daysBetween(p.from, p.to) > PULL_DAYS ? `Mỗi lần tải tối đa ${String(PULL_DAYS)} ngày` : null);

/** Kỳ mở sẵn trong hộp Tải giao dịch: kỳ đang lọc, dài quá thì lấy phần cuối. */
export const pullPeriod = ({ from, to }: { from: string; to: string }) => ({
  from: daysBetween(from, to) > PULL_DAYS ? addDays(to, 1 - PULL_DAYS) : from,
  to,
});

/** Câu của băng theo nguyên nhân máy chủ trả. Webhook không đi đường CRM hỏi SePay, nên chỉ khi ngân hàng mất kết nối bên
 * SePay mới nói tiền không về. */
export function lostText(cause: PaymentConnectionCause | undefined, since: string): string {
  const late = "CRM chưa kiểm lại được tiền về, tiền có thể ghi vào đơn chậm.";
  switch (cause) {
    case "bank_inactive":
      return `Tài khoản ngân hàng đang mất kết nối bên SePay${since}. Tiền về sẽ không ghi vào đơn cho tới khi nối lại tài khoản trong SePay.`;
    case "credentials":
      return `Khóa API SePay sai hoặc hết hạn${since}. ${late}`;
    case "account_missing":
      return `SePay không thấy tài khoản nhận tiền của shop${since}. ${late}`;
    case "unavailable":
    case undefined:
      return `CRM không hỏi được SePay${since}. ${late}`;
  }
}
