// Máy chủ giả của thanh toán trực tuyến (đường đề xuất ở src/screens/payments/pendingApi.ts). Chạy trong bộ nhớ, khởi
// động lại là về "chưa cài". Khóa gửi lên không được giữ lại: chỉ nhớ đã có và đúng hay sai (chữ "sai" trong khóa API
// là khóa sai). Thử lỗi trên đường dẫn màn: ?thu=khoa-sai, ?thu=sepay-loi, ?thu=bo-payment.settings.manage.
// Lượt thanh toán và giao dịch ngân hàng: các việc sau thêm dữ liệu và đường vào đây.
import type { PayAccount, PaySettings } from "../src/shared/paymentSettings.ts";
import { errOf, ok, uuid, type Reply } from "./reply.ts";
import type { Account } from "./taiKhoanGia.ts";

type Obj = Record<string, unknown>;
const err = errOf("tt");
const CHECK_MS = 1_000;
const WEBHOOK = "https://crm.elimaz.com.vn/hooks/sepay/gia0000000000000000000000000000k";

let settings: PaySettings = {
  webCheckoutEnabled: false,
  orderLinkEnabled: false,
  expiresMinutes: 30,
  version: 1,
};
let account: PayAccount | null = null;
/** Khóa API đang lưu là khóa sai. */
let badKey = false;
const done = new Map<string, Reply>();

const ready = () =>
  account !== null &&
  account.status === "active" &&
  account.hasApiKey &&
  account.hasWebhookKey &&
  account.lastCheckResult !== "sepay_credentials";

const text = (v: unknown) => (typeof v === "string" ? v : "");

function fields(body: Obj) {
  const bankBin = text(body.bankBin);
  const bankName = text(body.bankName);
  const accountNumber = text(body.accountNumber);
  const accountName = text(body.accountName).trim();
  const status = body.status === "paused" ? ("paused" as const) : ("active" as const);
  const valid =
    body.provider === "sepay" &&
    /^\d{6}$/u.test(bankBin) &&
    bankName !== "" &&
    /^\d{6,19}$/u.test(accountNumber) &&
    accountName !== "";
  return valid ? { provider: "sepay" as const, bankBin, bankName, accountNumber, accountName, status } : null;
}

function putSettings(body: Obj): Reply {
  if (body.version !== settings.version) return err(409, "version_conflict");
  const minutes = body.expiresMinutes;
  if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 10 || minutes > 120) {
    return err(422, "invalid_input");
  }
  const web = body.webCheckoutEnabled === true;
  const link = body.orderLinkEnabled === true;
  const turnsOn = (web && !settings.webCheckoutEnabled) || (link && !settings.orderLinkEnabled);
  if (turnsOn && !ready()) return err(409, "payment_account_not_ready");
  settings = {
    webCheckoutEnabled: web,
    orderLinkEnabled: link,
    expiresMinutes: minutes,
    version: settings.version + 1,
  };
  return ok(settings);
}

function check(thu: readonly string[]): Reply {
  const result = thu.includes("sepay-loi")
    ? "sepay_unavailable"
    : badKey || thu.includes("khoa-sai")
      ? "sepay_credentials"
      : "ok";
  setTimeout(() => {
    if (account === null) return;
    account = { ...account, lastCheckAt: new Date().toISOString(), lastCheckResult: result };
  }, CHECK_MS);
  return ok({ jobId: uuid(0xf5, Date.now() % 1_000_000) }, 202);
}

function write(method: string, path: string, body: Obj, thu: readonly string[]): Reply | undefined {
  if (method === "PUT" && path === "/api/v1/settings/payment") return putSettings(body);
  if (method === "POST" && path === "/api/v1/payment-accounts") {
    if (account !== null) return err(409, "already_exists");
    const f = fields(body);
    if (f === null) return err(422, "invalid_input");
    account = { ...f, id: uuid(0xf4, 1), hasApiKey: false, hasWebhookKey: false, webhookUrl: WEBHOOK, version: 1 };
    return ok(account, 201);
  }
  const m = /^\/api\/v1\/payment-accounts\/([^/]+)(\/credentials|\/check)?$/u.exec(path);
  if (m === null) return undefined;
  if (account === null || account.id !== m[1]) return err(404, "not_found");
  if (method === "POST" && m[2] === "/check") return check(thu);
  if (method !== "PUT") return undefined;
  if (body.version !== account.version) return err(409, "version_conflict");
  // Đổi tài khoản hay khóa thì kết quả kiểm cũ không còn đúng.
  const base: PayAccount = { ...account };
  delete base.lastCheckAt;
  delete base.lastCheckResult;
  if (m[2] === "/credentials") {
    const api = text(body.apiKey);
    const hook = text(body.webhookKey);
    if (api !== "") badKey = api.includes("sai");
    account = {
      ...base,
      hasApiKey: base.hasApiKey || api !== "",
      hasWebhookKey: base.hasWebhookKey || hook !== "",
      version: base.version + 1,
    };
    return ok(account);
  }
  const f = fields(body);
  if (f === null) return err(422, "invalid_input");
  account = { ...base, ...f, version: base.version + 1 };
  return ok(account);
}

export function thanhToanGia(
  method: string,
  url: URL,
  body: Obj,
  key: string | undefined,
  who: Account,
  referer: string | undefined,
): Reply | undefined {
  const path = url.pathname;
  if (path !== "/api/v1/settings/payment" && !path.startsWith("/api/v1/payment-accounts")) return undefined;
  const thu = new URL(referer ?? "/", "http://gia").searchParams.get("thu")?.split(",") ?? [];
  // payment.settings.manage: chỉ chủ shop.
  if (who !== "chu" || thu.includes("bo-payment.settings.manage")) return err(403, "forbidden");
  if (method === "GET") {
    if (path === "/api/v1/settings/payment") return ok(settings);
    if (path === "/api/v1/payment-accounts") {
      // ?thu=khoa-sai: tài khoản đang lưu coi như bị SePay từ chối khóa.
      const shown =
        account !== null && thu.includes("khoa-sai") ? { ...account, lastCheckResult: "sepay_credentials" } : account;
      return ok({ items: shown === null ? [] : [shown] });
    }
    return err(404, "not_found");
  }
  if (key === undefined) return err(400, "idempotency_key_required");
  const seen = done.get(key);
  if (seen !== undefined) return seen;
  const reply = write(method, path, body, thu);
  if (reply !== undefined && reply.status < 300) done.set(key, reply);
  return reply;
}
