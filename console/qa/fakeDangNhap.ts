// Đăng nhập, phiên, Sửa thông tin tài khoản của dev:gia, theo luật máy chủ sẽ làm (docs/plan/ky-thuat/
// phan-quyen-may-chu.md, PQ-7, PQ-8): mọi kiểu sai trả cùng 401 login_failed, 5 lần sai một tên thì khóa 15 phút, 20
// lần sai trong 10 phút thì 429. Phiên là cookie crm_gia_phien: chưa có hay "in" là đang đăng nhập (xem màn khác khỏi
// phải gõ mật khẩu), "out" là hết phiên (?phien=out trên địa chỉ trang, hay đăng xuất).
import { MAT_KHAU_THU } from "./matKhauThu.ts";
import { staffRow } from "./fakeNhanVien.ts";
import { ACCOUNT_STAFF } from "./quyenGia.ts";
import { ACCOUNTS, ACCOUNT_COOKIE, accountFromCookie, type Account } from "./taiKhoanGia.ts";

export const SESSION_COOKIE = "crm_gia_phien";

export const phienHet = (cookie: string | undefined): boolean =>
  new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=out(?:;|$)`, "u").test(cookie ?? "");

export const sessionCookie = (v: "in" | "out") => `${SESSION_COOKIE}=${v}; Path=/; SameSite=Lax`;

export interface AuthAnswer {
  status: number;
  body: unknown;
  cookies?: string[];
}

const fail = (status: number, error: string): AuthAnswer => ({ status, body: { error, request_id: "gia-dn-1" } });

const WINDOW = 10 * 60_000;
const passwords = new Map<Account, string>();
const contacts = new Map<Account, { email: string; phone: string }>();
const locked = new Map<string, { n: number; until: number }>();
let wrongAt: number[] = [];

const passwordOf = (a: Account) => passwords.get(a) ?? MAT_KHAU_THU;

function login(username: string, password: string, now: number): AuthAnswer {
  wrongAt = wrongAt.filter((t) => now - t < WINDOW);
  if (wrongAt.length >= 20) return fail(429, "rate_limited");
  const name = username.trim().toLowerCase();
  const lock = locked.get(name);
  const open = lock === undefined || lock.until === 0 || now >= lock.until;
  const account = ACCOUNTS.find((a) => staffRow(ACCOUNT_STAFF[a])?.username === name);
  if (
    !open ||
    account === undefined ||
    staffRow(ACCOUNT_STAFF[account])?.status !== "active" ||
    password !== passwordOf(account)
  ) {
    wrongAt.push(now);
    const n = (lock?.n ?? 0) + 1;
    locked.set(name, n >= 5 ? { n: 0, until: now + 15 * 60_000 } : { n, until: lock?.until ?? 0 });
    return fail(401, "login_failed");
  }
  locked.delete(name);
  return {
    status: 204,
    body: null,
    cookies: [sessionCookie("in"), `${ACCOUNT_COOKIE}=${account}; Path=/; SameSite=Lax`],
  };
}

function changePassword(account: Account, current: string, next: string): AuthAnswer {
  if (current !== passwordOf(account)) return fail(422, "wrong_password");
  const username = staffRow(ACCOUNT_STAFF[account])?.username ?? "";
  const length = Array.from(next).length;
  if (length < 12 || length > 128 || next.toLowerCase().includes(username)) return fail(422, "password_policy");
  passwords.set(account, next);
  return { status: 204, body: null };
}

function accountBody(account: Account): AuthAnswer {
  const row = staffRow(ACCOUNT_STAFF[account]);
  if (row === undefined) return fail(404, "not_found");
  const { email = "", phone = "" } = contacts.get(account) ?? {};
  return { status: 200, body: { username: row.username, displayName: row.displayName, email, phone } };
}

/** Trả lời giả cho đăng nhập và tài khoản của mình; undefined: đường khác. */
export function dangNhapGia(
  method: string,
  path: string,
  body: Record<string, unknown>,
  cookie: string | undefined,
  now = Date.now(),
): AuthAnswer | undefined {
  const account = accountFromCookie(cookie);
  const text = (k: string) => (typeof body[k] === "string" ? body[k] : "");
  if (method === "POST" && path === "/api/v1/auth/login") return login(text("username"), text("password"), now);
  if (method === "POST" && path === "/api/v1/auth/logout") {
    return { status: 204, body: null, cookies: [sessionCookie("out")] };
  }
  if (method === "PUT" && path === "/api/v1/me/password") return changePassword(account, text("current"), text("next"));
  if (path !== "/api/v1/me/account") return undefined;
  if (method === "PUT") {
    const row = staffRow(ACCOUNT_STAFF[account]);
    if (row === undefined || text("displayName").trim() === "") return fail(422, "invalid_input");
    row.displayName = text("displayName").trim();
    contacts.set(account, { email: text("email"), phone: text("phone") });
  }
  return accountBody(account);
}
