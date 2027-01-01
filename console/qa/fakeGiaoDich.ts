// Giao dịch ngân hàng giả của màn Xác nhận thanh toán (đường thật của openapi.yaml, TT-7). Tên người
// chuyển, số tài khoản, mã giao dịch đều bịa. Dòng Chờ thanh toán lấy từ lượt đang chờ của fakeThanhToan; tiền về ở đó
// thì ghi thêm dòng ở đây. Tải giao dịch lần đầu thêm 3 dòng, lần sau không thêm; ?thu=sepay-loi: không kéo được.
// Lệnh ở tab Cần xử lý đổi thật giao dịch, đơn, khoản phải hoàn (theo bảng của TT-5, TT-7). Thử lỗi: ?thu=het-hang (khôi
// phục đơn mà hết hàng), ?thu=het-hai-mon (hết hai món), ?thu=da-hoan
// (khoản hoàn đã ghi trả trước đó), ?thu=nguoi-khac (người khác vừa xử lý dòng đó), ?thu=xu-ly-loi (máy chủ lỗi).
import type { PaymentAttempt } from "../src/api/index.ts";
import type { BankTxn } from "../src/screens/payments/txnApi.ts";
import {
  applyPay,
  excessDebt,
  fold,
  hasOpenDebt,
  openPayDebt,
  orderVariants,
  payFacts,
  payOrderToCod,
  restorePayOrder,
} from "./fakeDon.ts";
import { ago, errOf, ok, uuid, type Reply } from "./reply.ts";

type Obj = Record<string, unknown>;
interface Waiting {
  orderId: string;
  orderCode: string;
  attempt: Omit<PaymentAttempt, "serverNow">;
}

const err = errOf("gd");
const LONG_NAME = "CONG TY TNHH THUONG MAI DICH VU VA XUAT NHAP KHAU THOI TRANG PHUONG NAM VIET";
const NAMES = ["TRAN THI BINH", "NGUYEN VAN AN", "LE HOANG YEN", "PHAM NGOC DUNG", "DANG THU LAN"];
const STAFF = ["Quyên", "Ngô Thị Mô Phỏng"];

/** Đơn mà dòng nghi trùng sẽ ghi vào khi chọn "là khoản riêng": đơn đầu tiên còn phải thu, không có thì dòng thành không khớp. */
const TWIN_ORDER = "DH26009006";

let seq = 0;
let rows: BankTxn[] | undefined;
let pulled = false;

const make = (t: Omit<BankTxn, "id" | "version">): BankTxn => ({ id: uuid(0xf7, ++seq), version: 1, ...t });
const bank = (n: number) => ({
  payerName: NAMES[n % NAMES.length] ?? "",
  payerAccount: `0000${String(100_200 + n * 137)}`,
  providerTxnId: `FT2636${String(4_000_000 + n * 7_919)}`,
});

/** Tiền vừa về theo mã của một lượt: đủ thì Hệ thống tự khớp, lệch (có reviewReason) thì vào Cần xử lý. */
export function recordMoney(t: Omit<BankTxn, "id" | "version" | "state">) {
  // Lượt đã trả dựng sẵn được ghi trước khi có danh sách.
  early.push(make({ payerName: "LE HOANG YEN", ...t, state: t.reviewReason === undefined ? "matched" : "review" }));
}
const early: BankTxn[] = [];

function boot(): BankTxn[] {
  const orders = payFacts();
  const byCode = (code: string) => {
    const o = orders.find((x) => x.code === code);
    return o === undefined ? {} : { orderId: o.id, orderCode: o.code };
  };
  // Đơn có tiền chuyển khoản sẵn: hai phần ba do Hệ thống khớp, còn lại nhân viên xác nhận.
  const matched = orders
    .filter((o) => o.banked > 0 && !o.code.startsWith("DH26009"))
    .map((o, n) =>
      make({
        orderId: o.id,
        orderCode: o.code,
        ...bank(n),
        occurredAt: o.at,
        content: `${o.code} chuyen khoan`,
        amount: o.banked,
        state: "matched",
        ...(n % 3 === 2 ? { confirmedBy: STAFF[n % 2] ?? "" } : {}),
      }),
    );
  const shipped = orders.find((o) => o.label === "shipping" && o.due > 0);
  // Máy đã mở khoản phải hoàn cho phần thừa và cho đơn đã gửi hãng.
  const over = orders.find((o) => o.code === "DH26009010");
  if (over !== undefined) openPayDebt(over.id, "order_excess", 100_000);
  if (shipped !== undefined) openPayDebt(shipped.id, "order_excess", shipped.due);
  const review: Omit<BankTxn, "id" | "version" | "state">[] = [
    {
      ...byCode("DH26009010"),
      ...bank(103),
      occurredAt: ago(20),
      content: "ELZ7K2M30",
      amount: 500_000,
      expected: 400_000,
      reviewReason: "overpaid",
    },
    {
      ...bank(104),
      payerName: LONG_NAME,
      occurredAt: ago(26),
      content: "Thanh toan tien hang thang 12 cho cua hang thoi trang, noi dung dai khong ghi ma chuyen khoan cua don",
      amount: 12_500_000,
      reviewReason: "unmatched",
    },
    // Ngân hàng không trả về tên, tài khoản người chuyển.
    {
      providerTxnId: "FT26364900001",
      occurredAt: ago(30),
      content: "mua ao",
      amount: 450_000,
      reviewReason: "unmatched",
    },
    {
      ...(shipped === undefined ? {} : byCode(shipped.code)),
      ...bank(105),
      occurredAt: ago(5),
      content: "ELZ7K2M31 tra tien ao",
      amount: shipped?.due ?? 300_000,
      reviewReason: "order_shipped",
    },
    // Trả theo mã cũ: tiền đã nằm trong đơn, dòng chỉ để báo.
    {
      ...byCode("DH26009010"),
      ...bank(106),
      occurredAt: ago(3),
      content: "ELZ7K2M29 tra theo ma cu",
      amount: 20_000,
      reviewReason: "old_code",
    },
    // Nghi trùng: chưa ghi tiền vào đơn nào, chưa có đơn.
    {
      ...bank(107),
      occurredAt: ago(2),
      content: `ELZ7K2M32 ${TWIN_ORDER}`,
      amount: 315_000,
      reviewReason: "possible_duplicate",
    },
  ];
  const resolved = Array.from({ length: 16 }, (_, n) =>
    make({
      ...bank(200 + n),
      occurredAt: ago(40 + n * 37),
      content: n % 2 === 0 ? "chuyen tien an trua" : "hoan ung",
      amount: 50_000 + n * 15_000,
      state: "resolved",
      resolution: "not_order_money",
      confirmedBy: STAFF[n % 2] ?? "",
    }),
  );
  return [...matched, ...review.map((t) => make({ ...t, state: "review" })), ...resolved];
}

const VN = 7 * 3_600_000;
const vnDay = (iso: string) => new Date(Date.parse(iso) + VN).toISOString().slice(0, 10);

/** Dòng chuyển thừa còn mở: hiện số còn phải hoàn; trả đủ hay được miễn thì tự đóng, không có người xác nhận (Hệ thống). */
function settleExcess(t: BankTxn) {
  delete t.refundRemaining;
  if (t.state !== "review" || t.reviewReason !== "overpaid") return;
  const debt = excessDebt(t.orderId ?? "");
  if (debt === undefined) return;
  if (debt.left > 0) t.refundRemaining = debt.left;
  else
    Object.assign(t, {
      state: "resolved",
      resolution: debt.repaid ? "excess_refunded" : "excess_not_due",
      version: t.version + 1,
    });
}

/** Dòng kèm giờ để lọc và xếp: lượt đang chờ tính theo lúc tạo. */
function all(waiting: readonly Waiting[]): { t: BankTxn; at: string }[] {
  rows ??= boot();
  const open = waiting.map(({ orderId, orderCode, attempt: a }) => ({
    t: {
      id: a.id,
      orderId,
      orderCode,
      content: a.transferCode,
      amount: a.amount,
      state: "waiting" as const,
      expiresAt: a.expiresAt,
      version: a.version,
    },
    at: new Date(Date.parse(a.expiresAt) - 30 * 60_000).toISOString(),
  }));
  const cancelled = new Set(
    payFacts()
      .filter((o) => o.label === "cancelled")
      .map((o) => o.id),
  );
  // Đơn chuyển thiếu đổi trạng thái theo đơn, nên tính lại mỗi lần đọc.
  for (const t of [...early, ...rows]) {
    if (t.reviewReason === "underpaid" && cancelled.has(t.orderId ?? "")) t.orderCancelled = true;
    else delete t.orderCancelled;
    settleExcess(t);
  }
  return [...open, ...[...early, ...rows].map((t) => ({ t, at: t.occurredAt ?? "" }))].sort((a, b) =>
    b.at.localeCompare(a.at),
  );
}

function filtered(waiting: readonly Waiting[], sp: URLSearchParams): BankTxn[] {
  const get = (k: string) => sp.get(k) ?? "";
  const has = (v: string | undefined, k: string) => fold(v ?? "").includes(fold(get(k)));
  return all(waiting)
    .filter(
      ({ t, at }) =>
        (get("from") === "" || vnDay(at) >= get("from")) &&
        (get("to") === "" || vnDay(at) <= get("to")) &&
        t.amount >= Number(get("amountFrom")) &&
        (get("amountTo") === "" || t.amount <= Number(get("amountTo"))) &&
        [t.content, t.providerTxnId].some((v) => has(v, "q")) &&
        has(t.orderCode, "orderCode") &&
        has(t.payerAccount, "account"),
    )
    .map(({ t }) => t);
}
const STATE_OF: Readonly<Record<string, BankTxn["state"]>> = { waiting: "waiting", paid: "matched", review: "review" };
/** Đã đóng mà tiền vẫn nằm trong đơn. */
const keptInOrder = (t: BankTxn) =>
  t.resolution === "paid_later" ||
  t.resolution === "excess_refunded" ||
  t.resolution === "excess_not_due" ||
  (t.resolution === "refund_opened" && t.reviewReason === "overpaid");
const inTab = (list: BankTxn[], tab: string) =>
  list.filter((t) => tab === "all" || t.state === STATE_OF[tab] || (tab === "paid" && keptInOrder(t)));

const csvCell = (v: string | number | undefined) => `"${String(v ?? "").replaceAll('"', '""')}"`;
function csv(list: readonly BankTxn[]): Reply {
  const head = [
    "ID đơn hàng",
    "Khách chuyển khoản",
    "Mã giao dịch",
    "Số tài khoản",
    "Ngày giao dịch",
    "Nội dung",
    "Số tiền",
  ];
  const lines = list.map((t) =>
    [t.orderCode, t.payerName, t.providerTxnId, t.payerAccount, t.occurredAt, t.content, t.amount]
      .map(csvCell)
      .join(","),
  );
  return ok({
    filename: "giao-dich.csv",
    rows: list.length,
    csv: `\uFEFF${[head.map(csvCell).join(","), ...lines].join("\r\n")}`,
  });
}

function pull(waiting: readonly Waiting[], body: Obj): Reply {
  const [from, to] = [String(body.from), String(body.to)];
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (!(days >= 1 && days <= 31)) return err(422, "invalid_input");
  const skipped = filtered(waiting, new URLSearchParams({ from, to })).filter((t) => t.state !== "waiting").length;
  const fresh = pulled
    ? []
    : [0.2, 0.4, 0.6]
        .map((h, n) =>
          make({
            ...bank(300 + n),
            occurredAt: ago(h),
            content: "khach moi chuyen, khong ghi ma",
            amount: 210_000 + n * 40_000,
            state: "review",
            reviewReason: "unmatched",
          }),
        )
        .filter((t) => vnDay(t.occurredAt ?? "") >= from && vnDay(t.occurredAt ?? "") <= to);
  if (fresh.length > 0) pulled = true;
  rows?.push(...fresh);
  return ok({ added: fresh.length, skipped });
}

/** Đơn vừa đủ tiền: dòng chuyển thiếu còn ở Cần xử lý của đơn tự đóng, không có người xác nhận (Hệ thống). */
function closeUnderpaid(orderId: string) {
  for (const t of [...early, ...(rows ?? [])]) {
    if (t.orderId === orderId && t.state === "review" && t.reviewReason === "underpaid")
      Object.assign(t, { state: "resolved", resolution: "paid_later", version: t.version + 1 });
  }
}

/** Gắn giao dịch vào đơn rồi xét lại như lúc tiền vừa về. */
function attach(t: BankTxn, orderId: string, onPaid: (t: BankTxn) => void): Reply {
  const o = payFacts().find((x) => x.id === orderId);
  if (t.reviewReason !== "unmatched") return err(409, "version_conflict");
  if (o === undefined) return err(404, "not_found");
  if (o.due <= 0) return err(409, "order_already_paid");
  Object.assign(t, { orderId, orderCode: o.code, version: t.version + 1 });
  const gone = o.label === "cancelled";
  if (gone || o.shipped) {
    openPayDebt(orderId, gone ? "order_cancel" : "order_excess", t.amount);
    return ok(Object.assign(t, { reviewReason: gone ? "order_cancelled" : "order_shipped" }));
  }
  const due = applyPay(orderId, t.amount);
  if (t.amount >= due) {
    onPaid(t);
    closeUnderpaid(orderId);
  }
  if (t.amount !== due)
    return ok(Object.assign(t, { expected: due, reviewReason: t.amount < due ? "underpaid" : "overpaid" }));
  delete t.reviewReason;
  return ok(Object.assign(t, { state: "matched", resolution: "attached", confirmedBy: STAFF[0] }));
}

function resolve(t: BankTxn, act: string, body: Obj, thu: readonly string[], onPaid: (t: BankTxn) => void): Reply {
  const finish = (resolution: string) =>
    ok(Object.assign(t, { state: "resolved", resolution, confirmedBy: STAFF[0], version: t.version + 1 }));
  if (thu.includes("xu-ly-loi")) return err(500, "internal");
  if (thu.includes("nguoi-khac") && t.state === "review") {
    finish("refunded_manually");
    t.confirmedBy = STAFF[1] ?? "";
  }
  if (t.state !== "review" || body.version !== t.version) return err(409, "version_conflict");
  const orderId = t.orderId ?? "";
  const fact = payFacts().find((x) => x.id === orderId);
  const cancelled = fact?.label === "cancelled";
  // Dòng chuyển thiếu còn treo trên đơn đã thu đủ: máy chủ từ chối chờ thêm, thu khi giao, hoàn.
  if (t.reviewReason === "underpaid" && fact !== undefined && !cancelled && fact.due <= 0 && act !== "restore-order")
    return err(409, "order_already_paid");
  switch (act) {
    case "attach":
      return attach(t, String(body.orderId), onPaid);
    case "restore-order": {
      const underpaid = t.reviewReason === "underpaid";
      if (t.reviewReason !== "order_cancelled" && !(underpaid && cancelled)) return err(422, "invalid_input");
      const short = thu.includes("het-hai-mon") ? 2 : thu.includes("het-hang") ? 1 : 0;
      if (short > 0) {
        const items = orderVariants(orderId)
          .slice(0, short)
          .map((variantId, available) => ({ variantId, available }));
        return { status: 409, body: { error: "out_of_stock", request_id: "gia-gd", ...items[0], items } };
      }
      // Chuyển thiếu: tiền đã nằm trong đơn.
      return restorePayOrder(orderId, underpaid ? 0 : t.amount)
        ? finish("order_restored")
        : err(409, "version_conflict");
    }
    case "convert-to-cod":
      if (t.reviewReason !== "underpaid" || cancelled) return err(409, "invalid_transition");
      payOrderToCod(orderId);
      return finish("to_cod");
    case "record": {
      // Khoản riêng: ghi tiền vào đơn theo mã chuyển khoản, như lúc tiền vừa về.
      if (t.reviewReason !== "possible_duplicate") return err(409, "invalid_transition");
      const o = payFacts().find((x) => x.code === TWIN_ORDER);
      t.reviewReason = "unmatched";
      if (o === undefined) return ok(Object.assign(t, { version: t.version + 1 }));
      const done = attach(t, o.id, onPaid);
      if (done.status >= 300) t.reviewReason = "possible_duplicate";
      return done;
    }
    default:
      break;
  }
  const note = typeof body.note === "string" ? body.note.trim() : "";
  switch (body.resolution) {
    case "refund_opened":
      if (thu.includes("da-hoan")) return finish("refunded");
      return hasOpenDebt(orderId) ? finish("refund_opened") : err(409, "refund_not_open");
    case "waiting_more":
      return t.reviewReason === "underpaid" ? finish("waiting_more") : err(422, "invalid_input");
    case "duplicate":
      return t.reviewReason === "possible_duplicate" ? finish("duplicate") : err(409, "invalid_transition");
    case "acknowledged":
      return t.reviewReason === "old_code" ? finish("acknowledged") : err(409, "invalid_transition");
    case "refunded_manually":
    case "not_order_money":
      return t.reviewReason === "unmatched" && note.length >= 5 && note.length <= 300
        ? finish(body.resolution)
        : err(422, "invalid_input");
    default:
      return err(422, "invalid_input");
  }
}

export function giaoDichGia(
  method: string,
  url: URL,
  body: Obj,
  waiting: readonly Waiting[],
  thu: readonly string[],
  /** Đơn vừa trả đủ nhờ gắn tay: lượt đang chờ của đơn đó là đã trả. */
  onPaid: (t: BankTxn) => void,
): Reply | undefined {
  const sp = url.searchParams;
  const one = /^\/api\/v1\/bank-transactions\/([^/]+)\/(attach|record|restore-order|resolve|convert-to-cod)$/u.exec(
    url.pathname,
  );
  if (one !== null && method === "POST") {
    const t = all(waiting).find((x) => x.t.id === one[1])?.t;
    return t === undefined ? err(404, "not_found") : resolve(t, one[2] ?? "", body, thu, onPaid);
  }
  switch (`${method} ${url.pathname.replace("/api/v1/bank-transactions", "")}`) {
    case "GET ": {
      const list = inTab(filtered(waiting, sp), sp.get("tab") ?? "all");
      const start = Number(sp.get("cursor") ?? "0");
      const end = start + Number(sp.get("limit") ?? "50");
      return ok({ items: list.slice(start, end), ...(end < list.length ? { nextCursor: String(end) } : {}) });
    }
    case "GET /counts": {
      const list = filtered(waiting, sp);
      return ok(Object.fromEntries(["all", "waiting", "paid", "review"].map((k) => [k, inTab(list, k).length])));
    }
    case "POST /export": {
      // Bộ lọc nằm trong thân, cùng tên với tham số của danh sách.
      const f = new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)]));
      return csv(inTab(filtered(waiting, f), f.get("tab") ?? "all"));
    }
    case "POST /pull":
      return thu.includes("sepay-loi") ? err(503, "payment_provider_unavailable") : pull(waiting, body);
    default:
      return err(404, "not_found");
  }
}
