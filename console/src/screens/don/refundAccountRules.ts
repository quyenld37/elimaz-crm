// Luật của tài khoản ngân hàng nhận tiền hoàn của khách và của việc ghi đã trả nhiều khoản một lần.
import type {
  CustomerBankAccount,
  CustomerBankAccountInput,
  PayRefundObligationRequest,
  RefundObligation,
} from "../../api";
import type { PayMethod } from "./refund";
import { formatMoney } from "../../shared/khung";
import { bankOf } from "../../shared/nganHang";
import { remaining } from "./refundRules";

export interface AccountDraft {
  /** Chữ trong ô Ngân hàng; chỉ tính là đã chọn khi có bankBin. */
  bankText: string;
  bankBin: string;
  bankAccount: string;
  accountHolder: string;
}

/** Dán "0123 456 789" hay có chấm, gạch vẫn nhận. */
export const digits = (s: string) => s.replace(/[\s.-]/gu, "");
/** Chủ tài khoản viết hoa, gọn khoảng trắng, như máy chủ lưu. */
export const holderText = (s: string) => s.trim().replace(/\s+/gu, " ").toUpperCase();

/** Cùng luật với máy chủ (customer.SaveBankAccount). Tên chủ tài khoản không buộc trùng tên khách. */
export function accountProblems(d: AccountDraft): Partial<Record<"bankBin" | "bankAccount" | "accountHolder", string>> {
  const errors: Partial<Record<"bankBin" | "bankAccount" | "accountHolder", string>> = {};
  if (bankOf(d.bankBin) === undefined) errors.bankBin = "Chọn một ngân hàng trong danh sách";
  if (!/^\d{6,19}$/u.test(d.bankAccount)) errors.bankAccount = "Số tài khoản từ 6 đến 19 số, không có chữ";
  const holder = holderText(d.accountHolder);
  if (holder === "") errors.accountHolder = "Nhập tên chủ tài khoản";
  else if (Array.from(holder).length > 120) errors.accountHolder = "Tên dài quá 120 ký tự";
  return errors;
}

/** Thân gửi máy chủ; null khi còn ô sai. */
export function accountInput(d: AccountDraft): CustomerBankAccountInput | null {
  const bank = bankOf(d.bankBin);
  if (bank === undefined || Object.keys(accountProblems(d)).length > 0) return null;
  return {
    bankBin: bank.bin,
    bankName: bank.name,
    bankAccount: d.bankAccount,
    accountHolder: holderText(d.accountHolder),
  };
}

/** "Vietcombank ••••5678": tên ngắn theo danh sách ngân hàng, mã lạ thì dùng tên máy chủ lưu. */
export const accountLabel = (a: CustomerBankAccount) => `${bankOf(a.bankBin)?.name ?? a.bankName} ••••${a.bankLast4}`;

/**
 * Thân của lệnh ghi đã trả. Chuyển khoản thì gửi kèm mã bản tài khoản đang thấy trên màn (không có = đang thấy "chưa có
 * tài khoản"): máy chủ chỉ chép đúng tài khoản người ghi đã xem, khách vừa đổi tài khoản thì từ chối (409).
 */
export function payBody(d: RefundObligation, amount: number, method: PayMethod): PayRefundObligationRequest {
  if (method === "Tiền mặt") return { amount, reference: method, method: "cash" };
  return {
    amount,
    reference: method,
    method: "transfer",
    ...(d.bankAccount === undefined ? {} : { bankAccountId: d.bankAccount.id }),
  };
}

/** Câu khi máy chủ từ chối vì khoản hoàn hay tài khoản nhận hoàn vừa đổi. */
export const TEXT_DEBT_CHANGED = "Khoản hoàn hoặc tài khoản nhận hoàn của khách vừa đổi. Xem lại rồi ghi lại.";

/** Các khoản ghi đã trả được trong một lượt: đang mở và còn tiền phải hoàn. */
export const payable = (rows: readonly RefundObligation[]) => rows.filter((d) => remaining(d) > 0);

export const totalRemaining = (rows: readonly RefundObligation[]) => rows.reduce((n, d) => n + remaining(d), 0);

/**
 * Tin xin tài khoản nhận hoàn, nhân viên đọc lại rồi tự gửi. Máy chủ nhận ra "đã nhắn xin" nhờ mã đơn và chữ "tài khoản"
 * trong tin đã gửi: sửa câu thì giữ hai thứ đó. Xưng "bạn" như lời nhắn của Quà sinh nhật (không đoán anh, chị từ tên).
 */
export const askMessage = (d: RefundObligation): string =>
  `Dạ shop ELIMAZ hoàn ${formatMoney(remaining(d))} cho đơn ${d.orderCode ?? ""} ạ. ` +
  "Bạn gửi giúp shop ngân hàng, số tài khoản và tên chủ tài khoản để shop chuyển khoản nhé.";
