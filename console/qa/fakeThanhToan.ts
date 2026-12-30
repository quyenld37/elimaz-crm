// Máy chủ giả của thanh toán trực tuyến (đường đề xuất ở src/screens/payments/pendingApi.ts). Chạy trong bộ nhớ, khởi
// động lại là về "chưa cài". Khóa gửi lên không được giữ lại: chỉ nhớ đã có và đúng hay sai (chữ "sai" trong khóa API
// là khóa sai). Thử lỗi trên đường dẫn màn: ?thu=khoa-sai, ?thu=sepay-loi, ?thu=bo-payment.settings.manage.
// Lượt thanh toán của đơn: đơn mẫu DH26009001 đến DH26009005 dựng ở yêu cầu /orders đầu tiên. ?thu=tien-ve-<mã đơn>: màn
// mở vài giây thì tiền của đơn đó về; Kiểm tra lại, Chuyển sang COD thì về ngay. Giao dịch ngân hàng: các việc sau thêm.
import type { PayAccount, PaySettings } from "../src/shared/paymentSettings.ts";
import type { PayAttempt } from "../src/screens/payments/pendingApi.ts";
import { awaitsPayment, expirePayOrder, orderVersion, payOrder, payOrderToCod, seedPayOrder } from "./fakeDon.ts";
import { errOf, ok, uuid, type Reply } from "./reply.ts";
import { accountPerms, type Account } from "./taiKhoanGia.ts";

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

// ---- Lượt thanh toán của đơn.
interface Turn {
  orderId: string;
  orderCode: string;
  attempt: Omit<PayAttempt, "serverNow">;
}
const MINUTE = 60_000;
/** Màn đã thấy đơn chờ bao lâu thì ?thu=tien-ve cho tiền về, để kịp nhìn màn tự đổi. */
const MONEY_AFTER_MS = 5_000;
const at = (minutes: number) => new Date(Date.now() + minutes * MINUTE).toISOString();
let turns: Turn[] | undefined;
const seenAt = new Map<string, number>();

/** `left`: còn bao nhiêu phút, số âm là đã qua hạn. */
function addTurn(n: number, left: number, who: number, goods: readonly (readonly [number, number])[]): Turn {
  const { id: orderId, code, amount } = seedPayOrder(n, at(left - 30), who, goods);
  const attempt = {
    id: uuid(0xf6, n),
    origin: "web_checkout" as const,
    amount,
    transferCode: `ELZ7K2M${String(n)}`,
    qrPayload: `gia-qr-${code}`,
    bankName: "MBBank",
    accountNumber: "0368222888",
    accountName: "HKD ELIMAZ",
    status: "pending" as const,
    expiresAt: at(left),
    version: 1,
  };
  return { orderId, orderCode: code, attempt };
}

function receive(t: Turn, paidAt = new Date().toISOString()) {
  payOrder(t.orderId, t.attempt.amount, paidAt);
  const got = {
    providerTxnId: `FT26364${String(700_000 + Number(t.orderCode.slice(-3)))}`,
    payerAccount: "0123456789",
  };
  Object.assign(t.attempt, { status: "paid", paidAt, version: t.attempt.version + 1, ...got });
}
const close = (t: Turn, status: "expired" | "cancelled") =>
  Object.assign(t.attempt, { status, version: t.attempt.version + 1 });

function boot(): Turn[] {
  const paid = addTurn(4, -10, 1, [[7, 450_000]]);
  receive(paid, at(-32));
  return [
    addTurn(1, 28.9, 0, [[0, 450_000]]),
    addTurn(2, 0.9, 2, [[3, 379_000]]),
    addTurn(3, 24.5, 6, [
      [9, 329_000],
      [12, 399_000],
    ]),
    paid,
    addTurn(5, -90, 3, [[6, 419_000]]),
  ];
}

/** Việc máy chủ tự làm: đơn đã hủy thì đóng lượt, quá hạn thì hủy đơn, ?thu=tien-ve thì tiền về. */
function runJobs(thu: readonly string[]): Turn[] {
  turns ??= boot();
  for (const t of turns) {
    if (t.attempt.status !== "pending") continue;
    if (!awaitsPayment(t.orderId)) close(t, "cancelled");
    else if (
      thu.includes(`tien-ve-${t.orderCode}`) &&
      Date.now() - (seenAt.get(t.orderId) ?? Infinity) > MONEY_AFTER_MS
    )
      receive(t);
    else if (Date.parse(t.attempt.expiresAt) <= Date.now()) {
      expirePayOrder(t.orderId, t.attempt.expiresAt);
      close(t, "expired");
    }
  }
  return turns;
}

function attemptOut(t: Turn, thu: readonly string[]): PayAttempt {
  if (thu.includes(`tien-ve-${t.orderCode}`) && !seenAt.has(t.orderId)) seenAt.set(t.orderId, Date.now());
  return { ...t.attempt, serverNow: new Date().toISOString() };
}

function orderPay(method: string, url: URL, body: Obj, thu: readonly string[], who: Account): Reply | undefined {
  const all = runJobs(thu);
  if (method === "GET" && url.pathname === "/api/v1/orders/payment-attempts") {
    const ids = url.searchParams.get("ids")?.split(",") ?? [];
    const items = all.filter((t) => ids.includes(t.orderId));
    return ok({ items: items.map((t) => ({ orderId: t.orderId, attempt: attemptOut(t, thu) })) });
  }
  const m = /^\/api\/v1\/orders\/([^/]+)\/payment-(attempt|recheck|to-cod)$/u.exec(url.pathname);
  if (m === null) return undefined;
  const t = all.find((x) => x.orderId === m[1]);
  const reply = () => ok({ attempt: t === undefined ? null : attemptOut(t, thu) });
  if (m[2] === "attempt") return method === "GET" ? reply() : undefined;
  if (method !== "POST") return undefined;
  if (!accountPerms(who, []).includes("order.update")) return err(403, "forbidden");
  const money = t?.attempt.status === "pending" && thu.includes(`tien-ve-${t.orderCode}`);
  if (m[2] === "recheck") {
    if (thu.includes("sepay-loi")) return err(503, "payment_provider_unavailable");
    if (money) receive(t);
    return reply();
  }
  if (money) receive(t);
  if (t?.attempt.status === "paid") return err(409, "payment_just_received");
  if (t?.attempt.status !== "pending" || body.version !== orderVersion(t.orderId)) return err(409, "version_conflict");
  payOrderToCod(t.orderId);
  close(t, "cancelled");
  return { status: 204, body: null };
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
  const thu = new URL(referer ?? "/", "http://gia").searchParams.get("thu")?.split(",") ?? [];
  if (/^\/api\/v1\/orders(\/|$)/u.test(path)) {
    const seen = key === undefined ? undefined : done.get(key);
    if (seen !== undefined) return seen;
    const reply = orderPay(method, url, body, thu, who);
    if (key !== undefined && reply !== undefined && reply.status < 300) done.set(key, reply);
    return reply;
  }
  if (path !== "/api/v1/settings/payment" && !path.startsWith("/api/v1/payment-accounts")) return undefined;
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
