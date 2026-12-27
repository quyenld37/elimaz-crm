// Luật của màn Sửa thông tin tài khoản. Máy chủ kiểm lại mọi điều; ở đây chỉ để báo đỏ đúng ô.
import { ApiError } from "../../app/errors";
import { TEXT_WEAK_PASSWORD, validatePassword } from "../../shared/passwordRules";

export interface Passwords {
  current: string;
  next: string;
  again: string;
}

export const NO_PASSWORDS: Passwords = { current: "", next: "", again: "" };

export function passwordErrors(p: Passwords, username: string): Partial<Passwords> {
  const next = validatePassword(p.next, username);
  return {
    ...(p.current === "" ? { current: "Nhập mật khẩu hiện tại" } : {}),
    ...(next === undefined ? (p.again === p.next ? {} : { again: "Hai mật khẩu chưa giống nhau" }) : { next }),
  };
}

/** null: lỗi không gắn với ô nào. */
export function serverErrors(e: unknown): Partial<Passwords> | null {
  if (!(e instanceof ApiError)) return null;
  if (e.code === "password_policy") return { next: TEXT_WEAK_PASSWORD };
  if (e.code === "wrong_password") return { current: "Mật khẩu hiện tại không đúng" };
  return null;
}

export function profileErrors(p: { displayName: string; email: string; phone: string }) {
  const phone = p.phone.replace(/[\s.-]/gu, "");
  return {
    ...(p.displayName.trim() === "" ? { displayName: "Nhập tên đầy đủ" } : {}),
    ...(p.email.trim() === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(p.email.trim())
      ? {}
      : { email: "Email chưa đúng" }),
    ...(phone === "" || /^(0|\+?84)\d{9,10}$/u.test(phone) ? {} : { phone: "Số điện thoại chưa đúng" }),
  };
}
