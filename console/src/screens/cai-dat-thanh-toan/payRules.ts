// Luật của màn Tài khoản ngân hàng (docs/plan/thanh-toan-truc-tuyen.md, việc 1).
import type { PaymentAccount } from "../../api";
import { ApiError } from "../../app/errors";
import { formatDateTime } from "../../shared/khung";
import { bankOf } from "../../shared/nganHang";

export interface AccountDraft {
  bankBin: string;
  accountNumber: string;
  accountName: string;
}

export function validateAccount(d: AccountDraft): Partial<Record<keyof AccountDraft, string>> {
  const errors: Partial<Record<keyof AccountDraft, string>> = {};
  if (bankOf(d.bankBin) === undefined) errors.bankBin = "Chọn ngân hàng";
  if (!/^\d{6,19}$/u.test(d.accountNumber)) errors.accountNumber = "Số tài khoản từ 6 đến 19 số, không có chữ";
  if (d.accountName.trim() === "") errors.accountName = "Nhập tên chủ tài khoản";
  return errors;
}

export function validateExpiry(text: string): string | undefined {
  const n = /^\d+$/u.test(text.trim()) ? Number(text.trim()) : NaN;
  return n >= 10 && n <= 120 ? undefined : "Hạn từ 10 đến 120 phút";
}

/** SePay từ chối khóa (mã đề xuất, như spx_credentials). */
const keyRejected = (a: PaymentAccount) => a.lastCheckResult === "sepay_credentials";

/** Bật công tắc được không, cùng điều kiện với máy chủ: có tài khoản đang dùng, đủ hai khóa. */
export type CanEnable = { ok: true } | { ok: false; why: string };

export function canEnable(a: PaymentAccount | undefined): CanEnable {
  const no = (why: string): CanEnable => ({ ok: false, why });
  if (a === undefined) return no("Thêm tài khoản nhận tiền trước");
  if (!a.hasApiKey || !a.hasWebhookKey) return no("Nhập đủ Khóa API và Khóa webhook trước");
  if (a.status === "paused") return no("Tài khoản đang tạm dừng");
  return { ok: true };
}

/** Đã nối: khóa không bị từ chối, và đã kiểm đạt hay SePay đã gọi về. */
const connected = (a: PaymentAccount) =>
  !keyRejected(a) && (a.lastCheckResult === "ok" || a.lastWebhookAt !== undefined);

export const webhookMissing = (a: PaymentAccount) => connected(a) && a.lastWebhookAt === undefined;

export function connectionLine(a: PaymentAccount | undefined, now: Date): string {
  if (a === undefined || !connected(a)) return "Chưa nối";
  if (a.lastWebhookAt === undefined) return "Đã nối, chưa thấy SePay gọi về";
  return `Đã nối, giao dịch gần nhất ${formatDateTime(a.lastWebhookAt, now)}`;
}

/** Kết quả lần kiểm gần nhất, chỉ từ mã của máy chủ. */
export function checkText(a: PaymentAccount): string | null {
  if (a.lastCheckResult === undefined) return null;
  if (a.lastCheckResult === "ok") return "Đã kết nối";
  if (keyRejected(a)) return "SePay không nhận khóa này";
  if (a.lastCheckResult === "sepay_account_missing") return "Khóa đúng nhưng SePay không có tài khoản ngân hàng này";
  if (a.lastCheckResult === "sepay_bank_inactive")
    return "Tài khoản ngân hàng đang mất kết nối bên SePay, vào SePay nối lại tài khoản";
  if (a.lastCheckResult === "sepay_unavailable") return "Chưa gọi được SePay, bấm Kiểm tra kết nối lại sau ít phút";
  return `Chưa kiểm được với SePay (mã ${a.lastCheckResult})`;
}

/** Sau khi bấm Kiểm tra kết nối, hỏi lại tài khoản theo nhịp này tới khi lần kiểm có kết quả mới, tối đa CHECK_WAIT. */
export const CHECK_POLL = 2000;
export const CHECK_WAIT = 30_000;

/** Lần kiểm vừa bấm đã có kết quả chưa: giờ kiểm của tài khoản khác giờ lúc bấm. */
export const checkDone = (a: Pick<PaymentAccount, "lastCheckAt">, before: string | undefined) =>
  a.lastCheckAt !== undefined && a.lastCheckAt !== before;

/** Câu của lỗi ghi ở màn này: xung đột phiên bản thì màn đã tải lại. */
export function payError(e: unknown): unknown {
  const conflict = e instanceof ApiError && e.code === "version_conflict";
  return conflict ? "Vừa đổi ở chỗ khác. Đã tải bản mới, xem lại rồi bấm lại." : e;
}
