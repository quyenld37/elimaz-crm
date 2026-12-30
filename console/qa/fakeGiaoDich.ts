// Giao dịch ngân hàng giả của màn Xác nhận thanh toán (đường đề xuất ở src/screens/payments/pendingApi.ts). Tên người
// chuyển, số tài khoản, mã giao dịch đều bịa. Dòng Chờ thanh toán lấy từ lượt đang chờ của fakeThanhToan; tiền về ở đó
// thì ghi thêm dòng ở đây. Tải giao dịch lần đầu thêm 3 dòng, lần sau không thêm; ?thu=sepay-loi: không kéo được.
import type { BankTxn, PayAttempt } from "../src/screens/payments/pendingApi.ts";
import { fold, payFacts } from "./fakeDon.ts";
import { ago, errOf, ok, uuid, type Reply } from "./reply.ts";

type Obj = Record<string, unknown>;
interface Waiting {
  orderId: string;
  orderCode: string;
  attempt: Omit<PayAttempt, "serverNow">;
}
/** Tệp xuất: thân là chữ, kèm loại tệp. */
type FileReply = Reply & { raw?: string; headers?: Record<string, string> };

const err = errOf("gd");
const LONG_NAME = "CONG TY TNHH THUONG MAI DICH VU VA XUAT NHAP KHAU THOI TRANG PHUONG NAM VIET";
const NAMES = ["TRAN THI BINH", "NGUYEN VAN AN", "LE HOANG YEN", "PHAM NGOC DUNG", "DANG THU LAN"];
const STAFF = ["Quyên", "Ngô Thị Mô Phỏng"];

let seq = 0;
let rows: BankTxn[] | undefined;
let pulled = false;

const make = (t: Omit<BankTxn, "id" | "version">): BankTxn => ({ id: uuid(0xf7, ++seq), version: 1, ...t });
const bank = (n: number) => ({
  payerName: NAMES[n % NAMES.length] ?? "",
  payerAccount: `0000${String(100_200 + n * 137)}`,
  providerTxnId: `FT2636${String(4_000_000 + n * 7_919)}`,
});

/** Tiền vừa về đủ cho một lượt: Hệ thống tự khớp. */
export function recordMoney(t: Omit<BankTxn, "id" | "version" | "state">) {
  // Lượt đã trả dựng sẵn được ghi trước khi có danh sách.
  early.push(make({ ...t, payerName: "LE HOANG YEN", state: "matched" }));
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
  const review: Omit<BankTxn, "id" | "version" | "state">[] = [
    {
      ...byCode("DH26009005"),
      ...bank(101),
      occurredAt: ago(1),
      content: "ELZ7K2M5 thanh toan don hang",
      amount: 419_000,
      reviewReason: "order_cancelled",
    },
    {
      ...byCode("DH26009009"),
      ...bank(102),
      occurredAt: ago(3),
      content: "ELZ7K2M29",
      amount: 450_000,
      expected: 500_000,
      reviewReason: "underpaid",
    },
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
      amount: 329_000,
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

/** Dòng kèm giờ để lọc và xếp: lượt đang chờ tính theo lúc tạo. */
function all(waiting: readonly Waiting[]): { t: BankTxn; at: string }[] {
  rows ??= boot();
  const open = waiting.map(({ orderId, orderCode, attempt: a }) => ({
    t: {
      id: a.id,
      attemptId: a.id,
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
const inTab = (list: BankTxn[], tab: string) => list.filter((t) => tab === "all" || t.state === STATE_OF[tab]);

const csvCell = (v: string | number | undefined) => `"${String(v ?? "").replaceAll('"', '""')}"`;
function csv(list: readonly BankTxn[]): FileReply {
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
  return {
    status: 200,
    body: null,
    raw: `\uFEFF${[head.map(csvCell).join(","), ...lines].join("\r\n")}`,
    headers: { "content-type": "text/csv; charset=utf-8" },
  };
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

export function giaoDichGia(
  method: string,
  url: URL,
  body: Obj,
  waiting: readonly Waiting[],
  down: boolean,
): FileReply | undefined {
  const sp = url.searchParams;
  switch (`${method} ${url.pathname.replace("/api/v1/bank-transactions", "")}`) {
    case "GET ": {
      const list = inTab(filtered(waiting, sp), sp.get("tab") ?? "all");
      const start = Number(sp.get("cursor") ?? "0");
      const end = start + Number(sp.get("size") ?? "50");
      return ok({ items: list.slice(start, end), ...(end < list.length ? { nextCursor: String(end) } : {}) });
    }
    case "GET /counts": {
      const list = filtered(waiting, sp);
      return ok(Object.fromEntries(["all", "waiting", "paid", "review"].map((k) => [k, inTab(list, k).length])));
    }
    case "GET /export":
      return csv(inTab(filtered(waiting, sp), sp.get("tab") ?? "all"));
    case "POST /pull":
      return down ? err(503, "payment_provider_unavailable") : pull(waiting, body);
    default:
      return err(404, "not_found");
  }
}
