// Luật của màn Tài khoản ngân hàng (docs/plan/thanh-toan-truc-tuyen.md, việc 1).
import { ApiError } from "../../app/errors";
import { formatDateTime } from "../../shared/khung";
import { bankOf } from "../../shared/nganHang";
import type { PayAccount } from "../../shared/paymentSettings";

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
export const keyRejected = (a: PayAccount) => a.lastCheckResult === "sepay_credentials";

export type CanEnable = { ok: true } | { ok: false; why: string };

export function canEnable(a: PayAccount | undefined): CanEnable {
  const no = (why: string): CanEnable => ({ ok: false, why });
  if (a === undefined) return no("Thêm tài khoản nhận tiền trước");
  if (!a.hasApiKey || !a.hasWebhookKey) return no("Nhập đủ Khóa API và Khóa webhook trước");
  if (a.status === "paused") return no("Tài khoản đang tạm dừng");
  if (keyRejected(a)) return no("SePay không nhận khóa này");
  return { ok: true };
}

/** Đã nối: khóa không bị từ chối, và đã kiểm đạt hay SePay đã gọi về. */
const connected = (a: PayAccount) => !keyRejected(a) && (a.lastCheckResult === "ok" || a.lastWebhookAt !== undefined);

export const webhookMissing = (a: PayAccount) => connected(a) && a.lastWebhookAt === undefined;

export function connectionLine(a: PayAccount | undefined, now: Date): string {
  if (a === undefined || !connected(a)) return "Chưa nối";
  if (a.lastWebhookAt === undefined) return "Đã nối, chưa thấy SePay gọi về";
  return `Đã nối, giao dịch gần nhất ${formatDateTime(a.lastWebhookAt, now)}`;
}

/** Kết quả lần kiểm gần nhất, chỉ từ mã của máy chủ. */
export function checkText(a: PayAccount): string | null {
  if (a.lastCheckResult === undefined) return null;
  if (a.lastCheckResult === "ok") return "Đã kết nối";
  if (keyRejected(a)) return "SePay không nhận khóa này";
  return `Chưa kiểm được với SePay (mã ${a.lastCheckResult})`;
}

/** Câu của lỗi ghi ở màn này: mã chưa có trong hợp đồng, và xung đột phiên bản đã tải lại. */
export function payError(e: unknown): unknown {
  if (!(e instanceof ApiError)) return e;
  if (e.code === "payment_account_not_ready") return "Tài khoản chưa đủ điều kiện để bật. Kiểm lại khóa và trạng thái.";
  if (e.code === "version_conflict") return "Vừa đổi ở chỗ khác. Đã tải bản mới, xem lại rồi bấm lại.";
  return e;
}
