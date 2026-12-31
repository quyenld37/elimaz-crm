// Máy chủ giả của thanh toán trực tuyến (đường và thân như openapi.yaml, TT-3, TT-4, TT-8). Chạy trong bộ nhớ, khởi
// động lại là về "chưa cài". Khóa gửi lên không được giữ lại: chỉ nhớ đã có. Thử lỗi trên đường dẫn màn: ?thu=khoa-sai, ?thu=bo-payment.settings.manage.
// Lượt thanh toán của đơn: đơn mẫu DH26009001 đến DH26009005 và DH26009011 (chuyển thiếu rồi quá hạn) dựng ở yêu cầu
// /orders đầu tiên. ?thu=tien-ve-<mã đơn>: màn mở vài giây thì tiền của đơn đó về; Chuyển sang COD, Hủy link thì về
// ngay. Đơn nhân viên lên DH26009006 đến DH26009008 để thử link thanh toán; ?thu=bat-link: coi như công tắc link ở Cài
// đặt đang bật; ?thu=link-ngan: link mới chỉ sống 20 giây; ?thu=mat-ket-noi: tài khoản nhận tiền đang mất kết nối. Giao
// dịch ngân hàng: fakeGiaoDich.ts.
import type { PaymentAccount, PaymentAttempt, PaymentSettings } from "../src/api/index.ts";
import type { BankTxn, ReviewReason } from "../src/screens/payments/txnApi.ts";
import {
  applyPay,
  awaitsPayment,
  expirePayOrder,
  linkableAmount,
  noteOrder,
  openPayDebt,
  payRest,
  orderCode,
  orderVersion,
  payOrderToCod,
  seedPayOrder,
  setPayAttempts,
} from "./fakeDon.ts";
import { giaoDichGia, recordMoney } from "./fakeGiaoDich.ts";
import { errOf, ok, uuid, type Reply } from "./reply.ts";
import { accountPerms, type Account } from "./taiKhoanGia.ts";

type Obj = Record<string, unknown>;
const err = errOf("tt");
const WEBHOOK = "https://hooks.elimaz.test/hooks/sepay/gia0000000000000000000000000000k";

let settings: PaymentSettings = {
  webCheckoutEnabled: false,
  orderLinkEnabled: false,
  expiresMinutes: 30,
  version: 0,
};
let account: PaymentAccount | null = null;
const SAMPLE: PaymentAccount = {
  id: uuid(0xf4, 2),
  provider: "sepay",
  bankBin: "970422",
  bankName: "MBBank",
  accountNumber: "0123456789",
  accountName: "HKD ELIMAZ",
  hasApiKey: true,
  hasWebhookKey: true,
  webhookUrl: WEBHOOK,
  status: "active",
  version: 1,
};
const done = new Map<string, Reply>();

/** ?thu=mat-ket-noi: mất kết nối từ 25 phút trước lúc máy giả chạy. */
const LOST_SINCE = new Date(Date.now() - 25 * 60_000).toISOString();

/** Tài khoản nhận tiền như các màn đang thấy, sau khi tính cách thử lỗi. */
function shownAccount(thu: readonly string[]): PaymentAccount | null {
  // ?thu=mat-ket-noi: như đã cài tài khoản nhưng lần kiểm gần nhất không gọi được SePay.
  if (thu.includes("mat-ket-noi")) return { ...SAMPLE, lastCheckAt: LOST_SINCE, lastCheckResult: "sepay_unavailable" };
  // ?thu=khoa-sai: tài khoản đang lưu coi như bị SePay từ chối khóa.
  return account !== null && thu.includes("khoa-sai") ? { ...account, lastCheckResult: "sepay_credentials" } : account;
}

function connectionStatus(thu: readonly string[]): Reply {
  const a = shownAccount(thu);
  const lost = a?.status === "active" && a.lastCheckResult !== undefined && a.lastCheckResult !== "ok";
  const cause = a?.lastCheckResult?.replace(/^sepay_/u, "");
  return ok({ connected: !lost, ...(lost ? { since: a.lastCheckAt ?? LOST_SINCE, cause } : {}) });
}

const ready = () => account !== null && account.status === "active" && account.hasApiKey && account.hasWebhookKey;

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

function write(method: string, path: string, body: Obj): Reply | undefined {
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
  if (m[2] === "/check") {
    if (method !== "POST") return undefined;
    // Máy chủ thật kiểm ở việc nền; ở đây có kết quả ngay (?thu=khoa-sai đổi kết quả lúc đọc).
    account = { ...account, lastCheckAt: new Date().toISOString(), lastCheckResult: "ok" };
    return ok({ jobId: uuid(0xf4, 9) }, 202);
  }
  if (method !== "PUT") return undefined;
  if (body.version !== account.version) return err(409, "version_conflict");
  // Đổi tài khoản hay khóa thì kết quả kiểm cũ không còn đúng.
  const base: PaymentAccount = { ...account };
  delete base.lastCheckAt;
  delete base.lastCheckResult;
  if (m[2] === "/credentials") {
    const api = text(body.apiKey);
    const hook = text(body.webhookKey);
    if (api === "" && hook === "") return err(422, "invalid_input");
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
  attempt: Omit<PaymentAttempt, "serverNow">;
}
const MINUTE = 60_000;
/** Màn đã thấy đơn chờ bao lâu thì ?thu=tien-ve cho tiền về, để kịp nhìn màn tự đổi. */
const MONEY_AFTER_MS = 5_000;
const at = (minutes: number) => new Date(Date.now() + minutes * MINUTE).toISOString();
let turns: Turn[] | undefined;
const seenAt = new Map<string, number>();

let turnSeq = 0;
function newTurn(
  o: { id: string; code: string; amount: number },
  left: number,
  origin: PaymentAttempt["origin"],
): Turn {
  const n = ++turnSeq;
  const attempt = {
    id: uuid(0xf6, n),
    origin,
    amount: o.amount,
    transferCode: `ELZ7K2M${String(n)}`,
    qrPayload: `gia-qr-${o.code}-${String(n)}`,
    bankName: "MBBank",
    accountNumber: "0123456789",
    accountName: "HKD ELIMAZ",
    status: "pending" as const,
    expiresAt: at(left),
    version: 1,
    ...(origin === "order_link" ? { linkUrl: `https://web.elimaz.com.vn/thanh-toan/gia-${String(n)}` } : {}),
  };
  return { orderId: o.id, orderCode: o.code, attempt };
}

/** `left`: còn bao nhiêu phút, số âm là đã qua hạn. */
const addTurn = (n: number, left: number, who: number, goods: readonly (readonly [number, number])[]) =>
  newTurn(seedPayOrder(n, at(left - 30), who, goods), left, "web_checkout");

const markPaid = (t: Turn, paidAt: string) =>
  Object.assign(t.attempt, { status: "paid", paidAt, version: t.attempt.version + 1 });

/** Tiền về đủ phần đơn còn thu (đơn trả thiếu thì chỉ phần còn thiếu). */
function receive(t: Turn, paidAt = new Date().toISOString()) {
  const amount = payRest(t.orderId, paidAt);
  const got = {
    providerTxnId: `FT26364${String(700_000 + Number(t.orderCode.slice(-3)))}`,
    payerAccount: "0000100199",
  };
  markPaid(t, paidAt);
  recordMoney({
    orderId: t.orderId,
    orderCode: t.orderCode,
    occurredAt: paidAt,
    content: t.attempt.transferCode,
    amount,
    ...got,
  });
}
const close = (t: Turn, status: "expired" | "cancelled") =>
  Object.assign(t.attempt, { status, version: t.attempt.version + 1 });

/** Tiền lệch về theo mã của một lượt. */
const odd = (
  t: Turn,
  reviewReason: ReviewReason,
  x: Pick<BankTxn, "amount" | "occurredAt" | "payerName" | "expected">,
) => {
  recordMoney({
    ...x,
    orderId: t.orderId,
    orderCode: t.orderCode,
    payerAccount: `00001007${t.orderCode.slice(-2)}`,
    providerTxnId: `FT263648000${t.orderCode.slice(-2)}`,
    content: `${t.attempt.transferCode} thanh toan don hang`,
    reviewReason,
  });
};

function boot(): Turn[] {
  const paid = addTurn(4, -10, 1, [[7, 450_000]]);
  receive(paid, at(-32));
  // Tiền về sau khi đơn quá hạn; khách chuyển thiếu, đơn vẫn chờ. Đơn chuyển thừa: giao dịch ở fakeGiaoDich.ts.
  const late = addTurn(5, -90, 3, [[6, 419_000]]);
  odd(late, "order_cancelled", { payerName: "PHAM NGOC DUNG", amount: 419_000, occurredAt: at(-60) });
  const less = addTurn(9, 26, 8, [[10, 500_000]]);
  applyPay(less.orderId, 450_000, at(-2));
  odd(less, "underpaid", { payerName: "DANG THU LAN", amount: 450_000, occurredAt: at(-2), expected: 500_000 });
  // Chuyển thiếu rồi quá hạn: đơn 620.000đ, đã nhận 600.000đ.
  const dead = addTurn(11, -90, 2, [
    [1, 300_000],
    [4, 320_000],
  ]);
  applyPay(dead.orderId, 600_000, at(-100));
  odd(dead, "underpaid", { payerName: "TRAN THI BINH", amount: 600_000, occurredAt: at(-100), expected: 620_000 });
  seedPayOrder(10, at(-1_500), 9, [[11, 400_000]], { label: "confirmed", prepaid: 400_000 });
  // Đơn nhân viên lên chưa có link, khách đã trả trước một phần.
  seedPayOrder(8, at(-15), 7, [[8, 850_000]], { label: "awaiting_customer", prepaid: 200_000 });
  return [
    addTurn(1, 28.9, 0, [[0, 450_000]]),
    addTurn(2, 0.9, 2, [[3, 379_000]]),
    addTurn(3, 24.5, 6, [
      [9, 329_000],
      [12, 399_000],
    ]),
    paid,
    late,
    less,
    dead,
    // Đơn nhân viên lên: link còn hạn; link hết hạn, đơn vẫn nguyên.
    newTurn(seedPayOrder(6, at(-60), 4, [[2, 600_000]], { label: "new" }), 27.5, "order_link"),
    newTurn(seedPayOrder(7, at(-200), 5, [[5, 459_000]], { label: "confirmed" }), -40, "order_link"),
  ];
}

/** Việc máy chủ tự làm: đơn đã hủy thì đóng lượt, quá hạn thì hủy đơn, ?thu=tien-ve thì tiền về. */
function runJobs(thu: readonly string[]): Turn[] {
  turns ??= boot();
  for (const t of turns) {
    if (t.attempt.status !== "pending") continue;
    const link = t.attempt.origin === "order_link";
    // Link: đơn đổi số tiền phải thu, đã gửi hãng hay đã đóng thì link tự hủy.
    if (link ? linkableAmount(t.orderId) !== t.attempt.amount : !awaitsPayment(t.orderId)) close(t, "cancelled");
    else if (
      thu.includes(`tien-ve-${t.orderCode}`) &&
      Date.now() - (seenAt.get(t.orderId) ?? Infinity) > MONEY_AFTER_MS
    )
      receive(t);
    else if (Date.parse(t.attempt.expiresAt) <= Date.now()) {
      // Link hết hạn chỉ đóng link, đơn nhân viên lên giữ nguyên.
      if (!link) {
        expirePayOrder(t.orderId, t.attempt.expiresAt);
        // Đơn mẫu có tiền về sau hạn: máy mở khoản phải hoàn đúng số đó. Đơn đã ghi tiền thì lệnh hủy tự mở.
        if (t.orderCode === "DH26009005") openPayDebt(t.orderId, "order_cancel", t.attempt.amount);
      }
      close(t, "expired");
    }
  }
  return turns;
}

/** Như getOrder: linkUrl chỉ có khi lượt là link đang chờ. */
function attemptOut({ attempt }: Turn): PaymentAttempt {
  const out: PaymentAttempt = { ...attempt, serverNow: new Date().toISOString() };
  if (out.status !== "pending") delete out.linkUrl;
  return out;
}
setPayAttempts((orderId) => {
  const t = turns?.find((x) => x.orderId === orderId);
  return t === undefined ? undefined : attemptOut(t);
});

const vnd = (n: number) => `${n.toLocaleString("vi-VN")}đ`;

/** Lượt không đóng được: tiền vừa về, hay đơn không có lượt đang chờ. */
const refused = (t: Turn | undefined) =>
  err(409, t?.attempt.status === "paid" ? "payment_just_received" : "invalid_transition");

function dropLink(t: Turn | undefined, body: Obj): Reply {
  if (t?.attempt.status !== "pending" || t.attempt.origin !== "order_link") return refused(t);
  if (body.version !== t.attempt.version) return err(409, "version_conflict");
  close(t, "cancelled");
  noteOrder(t.orderId, `Hủy link thanh toán ${vnd(t.attempt.amount)}`, true);
  return ok(attemptOut(t));
}

/** Tạo link. Còn link đang nhận tiền thì trả lại đúng link đó. */
function makeLink(all: Turn[], orderId: string, thu: readonly string[]): Reply {
  const out = (t: Turn) => {
    const { linkUrl, ...attempt } = attemptOut(t);
    return ok({ attempt, linkUrl });
  };
  const t = all.find((x) => x.orderId === orderId);
  const live = t?.attempt.status === "pending" ? t : undefined;
  if (!thu.includes("bat-link") && !(settings.orderLinkEnabled && ready())) return err(409, "payment_link_disabled");
  if (live?.attempt.origin === "order_link") return out(live);
  const amount = linkableAmount(orderId);
  if (amount === null || live !== undefined) return err(409, "payment_link_unavailable");
  const left = thu.includes("link-ngan") ? 1 / 3 : settings.expiresMinutes;
  const made = newTurn({ id: orderId, code: orderCode(orderId), amount }, left, "order_link");
  // Lượt mới thay lượt cũ của đơn.
  if (t !== undefined) all.splice(all.indexOf(t), 1);
  all.push(made);
  seenAt.delete(orderId);
  noteOrder(orderId, `Tạo link thanh toán ${vnd(amount)}`, true);
  return out(made);
}

function orderPay(method: string, url: URL, body: Obj, thu: readonly string[], who: Account): Reply | undefined {
  const all = runJobs(thu);
  if (method === "GET") {
    // Đọc đơn, danh sách: fakeDon trả lời; ở đây chỉ nhớ lúc màn thấy đơn, cho ?thu=tien-ve.
    for (const t of all)
      if (thu.includes(`tien-ve-${t.orderCode}`) && !seenAt.has(t.orderId)) seenAt.set(t.orderId, Date.now());
    return undefined;
  }
  const m = /^\/api\/v1\/orders\/([^/]+)\/payment-(to-cod|link|link\/cancel|recheck)$/u.exec(url.pathname);
  if (m === null || method !== "POST") return undefined;
  if (!accountPerms(who, []).includes("order.update")) return err(403, "forbidden");
  const orderId = m[1] ?? "";
  if (m[2] === "link") return makeLink(all, orderId, thu);
  const t = all.find((x) => x.orderId === orderId);
  if (m[2] === "recheck") {
    // Kiểm tra lại: ?thu=sepay-loi không hỏi được; ?thu=tien-ve-<mã đơn> thì thấy tiền.
    if (t === undefined) return err(404, "not_found");
    if (thu.includes("sepay-loi")) return err(503, "payment_provider_unavailable");
    const found = t.attempt.status === "pending" && thu.includes(`tien-ve-${t.orderCode}`);
    if (found) receive(t);
    return ok({ added: found ? 1 : 0, skipped: 0 });
  }
  if (t?.attempt.status === "pending" && thu.includes(`tien-ve-${t.orderCode}`)) receive(t);
  if (m[2] === "link/cancel") return dropLink(t, body);
  if (t?.attempt.status !== "pending" || !awaitsPayment(orderId)) return refused(t);
  if (body.version !== orderVersion(orderId)) return err(409, "version_conflict");
  close(t, "cancelled");
  return ok(payOrderToCod(orderId));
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
    // Tạo link không lưu câu trả lời theo khóa, vì có link.
    if (seen !== undefined) return path.endsWith("/payment-link") ? err(409, "already_processed") : seen;
    const reply = orderPay(method, url, body, thu, who);
    if (key !== undefined && reply !== undefined && reply.status < 300) done.set(key, reply);
    return reply;
  }
  const status = method === "GET" && path === "/api/v1/payments/connection-status";
  if (status || path.startsWith("/api/v1/bank-transactions")) {
    if (!accountPerms(who, []).includes("cash.payments.record") || thu.includes("bo-cash.payments.record"))
      return err(403, "forbidden");
    if (status) return connectionStatus(thu);
    const seen = key === undefined ? undefined : done.get(key);
    if (seen !== undefined) return seen;
    const waiting = runJobs(thu).filter((t) => t.attempt.status === "pending");
    const reply = giaoDichGia(method, url, body, waiting, thu, (paid) => {
      const t = turns?.find((x) => x.orderId === paid.orderId && x.attempt.status === "pending");
      if (t !== undefined) markPaid(t, new Date().toISOString());
    });
    if (key !== undefined && reply !== undefined && reply.status < 300) done.set(key, reply);
    return reply;
  }
  if (path !== "/api/v1/settings/payment" && !path.startsWith("/api/v1/payment-accounts")) return undefined;
  // payment.settings.manage: chỉ chủ shop.
  if (who !== "chu" || thu.includes("bo-payment.settings.manage")) return err(403, "forbidden");
  if (method === "GET") {
    if (path === "/api/v1/settings/payment")
      return ok(thu.includes("bat-link") ? { ...settings, orderLinkEnabled: true } : settings);
    if (path === "/api/v1/payment-accounts") {
      const shown = shownAccount(thu);
      return ok({ items: shown === null ? [] : [shown] });
    }
    return err(404, "not_found");
  }
  if (key === undefined) return err(400, "idempotency_key_required");
  const seen = done.get(key);
  if (seen !== undefined) return seen;
  const reply = write(method, path, body);
  if (reply !== undefined && reply.status < 300) done.set(key, reply);
  return reply;
}
