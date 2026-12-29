// CTV giả cho hồ sơ "thuong" của dev:gia (các màn /ctv): 60 CTV đủ năm trạng thái (30 đang hoạt động) và 2 hồ sơ đã
// xóa. Họ tên, SĐT bịa. Mọi số tiền cộng ra từ sổ (`ledger`) và đơn của từng người, nên các màn khớp nhau.
// CRM_CTV_SO=0 hay 1: chỉ lấy chừng ấy CTV, để xem danh sách trống và một dòng.
import type {
  Affiliate,
  AffiliateBalances,
  AffiliateDetail,
  AffiliateListItem,
  AffiliateReportRow,
  AffiliateStatus,
  AffiliateTier,
  Attribution,
  AttributionBuyer,
  Commission,
  FullPayoutProfile,
  LedgerEntry,
  MaskedPayoutProfile,
  StaffPayoutProfile,
  PayoutRunList,
  WebAffiliateLink,
} from "../src/api/index.ts";
import { caiDatGia } from "./fakeCtvCaiDat.ts";
import { duyetGia } from "./fakeCtvDuyet.ts";
import { deliverCtvOrder, orderFacts, seedCtvOrder } from "./fakeDon.ts";
import { normPhone } from "./normPhone.ts";
import { ME, OTHER, kyChi, type PastPayout, type ReviewCounts } from "./fakeKyChi.ts";

const DAY = 86_400_000;
/** Chờ sau giao mới được duyệt, ngưỡng chi, mức bắt đầu khấu trừ thuế: như cài đặt mặc định. */
const WAIT = 14;
const THRESHOLD = 200_000;
const TAX_FROM = 5_000_000;

const FAMILY = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Ngô", "Dương", "Lý"];
const MIDDLE = ["Thị", "Thu", "Ngọc", "Minh", "Phương", "Khánh"];
const GIVEN = ["Hạnh", "Vân", "Trang", "Yến", "Nhung", "Loan", "Thảo", "Quỳnh", "Tâm", "Huệ", "Ly", "Sen", "Xuân"];

const pick = (list: readonly string[], n: number) => list[n % list.length] ?? "";
const hex = (n: number, len: number) => n.toString(16).padStart(len, "0");
const idOf = (n: number) => `0195f3b2-0030-7000-8000-${hex(n, 12)}`;

export interface FakeCtvRow {
  affiliate: Affiliate;
  /** Hồ sơ nhận tiền, số đầy đủ (bịa); chỉ reveal trả ra nguyên, đường khác qua `masked`. */
  profile: FullPayoutProfile | null;
  /** Lần duyệt hồ sơ nhận tiền gần nhất. Để riêng: kết quả PUT và xem số đầy đủ không có phần này. */
  approval?: Pick<StaffPayoutProfile, "approveNote" | "verifiedBy" | "verifiedByName">;
  /** Người nhập hồ sơ nhận tiền gần nhất: không tự duyệt được, trừ Chủ shop. */
  enteredBy?: string;
  /** Cũ trước, mới sau. */
  ledger: LedgerEntry[];
  ordersRecent: number;
  deliveredRecent: number;
}

/** Số dư bằng tổng các dòng sổ. */
export function balancesOf(r: FakeCtvRow): AffiliateBalances {
  const sum = (k: "pending" | "approved" | "paid" | "taxWithheld") => r.ledger.reduce((n, e) => n + e[k], 0);
  return {
    estimated: COMMISSIONS.filter((c) => c.affiliateId === r.affiliate.id && c.status === "estimated").reduce(
      (n, c) => n + (c.amount ?? 0) - c.reversedAmount,
      0,
    ),
    pending: sum("pending"),
    approved: sum("approved"),
    paid: sum("paid"),
    taxWithheld: sum("taxWithheld"),
  };
}

/** 60 trạng thái theo thứ tự rải đều: 30 đang hoạt động, 12 chờ duyệt, 6 tạm dừng, 7 đã đóng, 5 từ chối. */
const STATUSES: readonly AffiliateStatus[] = (() => {
  const all = (
    [
      ["active", 30],
      ["pending", 12],
      ["suspended", 6],
      ["closed", 7],
      ["rejected", 5],
    ] as const
  ).flatMap(([s, n]) => Array.from({ length: n }, () => s));
  return all.map((_, i) => all[(i * 7) % all.length] ?? "active");
})();

const activeAt = (nth: number) => STATUSES.flatMap((s, i) => (s === "active" ? [i] : []))[nth] ?? 0;
/** Người có số dư âm (hoàn hàng sau khi đã trả), người bị khấu trừ thuế, người tên dài. */
const NEGATIVE = activeAt(1);
const TAXED = activeAt(2);
const LONG = activeAt(3);
/** Hai CTV của bảng ví dụ việc 11, đều hoa hồng 10%: "Thử" (đặt 50 đơn) và "Mẫu". Người dùng chung CCCD, tài khoản. */
const THU = activeAt(9);
const MAU = activeAt(18);
const SAME_ID = activeAt(25);
const SAME_BANK = activeAt(14);
/** Người đủ mọi điều kiện chi (xem build), kỳ tới bị khấu trừ thuế. */
const BIG = STATUSES.findIndex(
  (s, i) => s === "active" && i > 10 && i % 7 !== 3 && i % 5 < 2 && i % 8 !== 5 && i % 4 !== 1,
);

const codes = new Map<string, number>();
/** Mã đã từng cấp, kể cả mã đã nghỉ: không cấp lại. */
const USED = new Set<string>();
function codeOf(name: string): string {
  const last =
    name
      .replace(/\(.*\)/u, "")
      .trim()
      .split(" ")
      .at(-1) ?? "";
  const prefix =
    last
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[đĐ]/gu, "d")
      .replace(/[^a-z]/giu, "")
      .toUpperCase()
      .slice(0, 6) || "CTV";
  let n = codes.get(prefix) ?? 0;
  const next = () => `${prefix}${String(++n).padStart(3, "0")}`;
  let code = next();
  while (USED.has(code)) code = next();
  codes.set(prefix, n);
  USED.add(code);
  return code;
}

type Attr = Omit<Attribution, "commission">;

const COMMISSIONS: Commission[] = [];
const ATTRIBUTIONS: Attr[] = [];
/** Các lần trả đã qua, để dựng kỳ chi cũ (fakeKyChi). */
const PAST: PastPayout[] = [];
/** Bút toán thuộc hoa hồng nào. */
const ENTRY_OF = new Map<string, string>();
/** Tên quy tắc đã áp cho hoa hồng nào. */
const RULE_OF = new Map<string, string>();

/** Quy tắc áp lúc đặt đơn, khớp các quy tắc đang dùng của fakeCtvCaiDat: sản phẩm trước nhóm trước mặc định. */
function ruleFor(productName: string, tier: AffiliateTier): { name: string; rateBp: number } {
  if (/^sơ mi/iu.test(productName)) return { name: "Áo sơ mi", rateBp: 800 };
  return tier === "koc" ? { name: "KOC", rateBp: 1500 } : { name: "Mặc định 10%", rateBp: 1000 };
}

interface FakeBuyer {
  /** Khóa giả, không phải SĐT, địa chỉ thật. */
  phone: string;
  home: string;
  name?: string;
}
const BUYERS = new Map<string, FakeBuyer>();
/** Đơn đổi hàng → đơn gốc. */
const EXCHANGES = new Map<string, string>();
/** Đơn từng giữ rồi được cho tính. */
const RELEASED = new Set<string>();

const ITEMS = [
  ["Sơ mi dài tay linen nữ - Xanh - S", "EA27.044-XANH-S"],
  ["Đầm lụa cổ V tay lỡ dáng xòe công sở, có đai rời cùng màu (bản phối đặc biệt) - Đỏ đô - XL", "EA26.118-DODO-XL"],
  ["Chân váy bút chì xẻ sau - Đen - M", "EA25.210-DEN-M"],
  ["Quần âu ống suông cạp cao - Be - L", "EA24.077-BE-L"],
  ["Áo kiểu cổ nơ tay phồng - Trắng - S", "EA27.090-TRANG-S"],
] as const;

interface LineSpec {
  eligible: number;
  qty?: number;
  returned?: number;
  /** Món thứ mấy của ITEMS; bỏ trống: lấy lần lượt. */
  item?: number;
  /** Lúc đặt đơn không quy tắc nào khớp. */
  noRule?: boolean;
}

interface OrderSpec {
  code: string;
  /** Giao cách đây mấy ngày; bỏ trống: chưa giao xong. */
  delivered?: number;
  /** Chưa giao thì đặt cách đây mấy ngày. */
  placed?: number;
  lines: readonly LineSpec[];
  source?: Attribution["sourceType"];
  review?: Attribution["reviewStatus"];
  reason?: string;
  note?: string;
  by?: string;
  /** Người mua; bỏ trống: mỗi đơn một người. */
  buyer?: FakeBuyer;
  /** Đơn đổi của đơn này. */
  exchangeOf?: string;
  /** Từng giữ, đã cho tính. */
  released?: boolean;
  /** Còn phiếu trả hàng đang mở: hết hạn vẫn chờ. */
  returnOpen?: boolean;
}

const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

type Money = Partial<Pick<LedgerEntry, "pending" | "approved" | "paid" | "taxWithheld">>;

function entry(
  r: FakeCtvRow,
  kind: LedgerEntry["kind"],
  at: string,
  orderCode: string,
  delta: Money,
  commissionId?: string,
  reason = "",
  by = "Thu Hà",
  reasonCode?: LedgerEntry["reasonCode"],
) {
  const id = `${r.affiliate.id}-${String(r.ledger.length)}`;
  if (commissionId !== undefined) ENTRY_OF.set(id, commissionId);
  r.ledger.push({
    id,
    kind,
    reason,
    actorType: kind === "payout" ? "staff" : "system",
    ...(kind === "payout" ? { actorName: by } : {}),
    createdAt: at,
    ...(commissionId === undefined ? {} : { commissionId }),
    orderCode,
    pending: 0,
    approved: 0,
    paid: 0,
    taxWithheld: 0,
    ...(reasonCode === undefined ? {} : { reasonCode }),
    ...delta,
  });
}

let orderNo = 0;

/** Một đơn của CTV: ghi nhận, hoa hồng từng món, bút toán tới lúc được duyệt. Đơn mở xem được ở màn Đơn hàng giả. */
function addOrder(r: FakeCtvRow, spec: OrderSpec): Commission[] {
  const n = ++orderNo;
  const a = r.affiliate;
  const days = spec.delivered;
  const createdAt = ago(days === undefined ? (spec.placed ?? 2) : days + 4);
  const lines = spec.lines.map((l, k) => {
    const [productName, sku] = ITEMS[(l.item ?? n + k) % ITEMS.length] ?? ITEMS[0];
    return { ...l, qty: l.qty ?? 1, productName, sku };
  });
  const { orderId, itemIds } = seedCtvOrder(
    n,
    spec.code,
    createdAt,
    days === undefined ? "shipping" : "delivered",
    lines.map((l) => ({ name: l.productName, sku: l.sku, qty: l.qty, price: l.eligible / l.qty })),
    spec.buyer?.name,
  );
  BUYERS.set(orderId, spec.buyer ?? { phone: `sdt-${String(n)}`, home: `nha-${String(n)}` });
  if (spec.exchangeOf !== undefined) {
    const from = ATTRIBUTIONS.find((x) => x.orderCode === spec.exchangeOf);
    if (from !== undefined) EXCHANGES.set(orderId, from.orderId);
  }
  if (spec.released === true) RELEASED.add(orderId);
  const review = spec.review ?? "ok";
  const reviewedAt = spec.by === undefined ? undefined : ago(Math.max((days ?? spec.placed ?? 2) - 1, 0));
  ATTRIBUTIONS.push({
    id: idOf(2_000 + n),
    orderId,
    orderCode: spec.code,
    orderStatus: days === undefined ? "confirmed" : "delivered",
    affiliateId: a.id,
    affiliateCode: a.code ?? "",
    affiliateName: a.fullName,
    sourceType: spec.source ?? (n % 2 === 0 ? "code" : "link"),
    model: "last_click",
    windowDays: 7,
    reviewStatus: review,
    reviewReason: spec.reason ?? "",
    attributedAt: createdAt,
    grandTotal: lines.reduce((x, l) => x + l.eligible, 0),
    version: 1,
    ...(spec.by === undefined ? {} : { reviewedByName: spec.by, reviewedAt }),
    ...(spec.note === undefined ? {} : { reviewNote: spec.note }),
  });
  // Máy chủ từ chối ngay lúc ghi nhận (tự mua) thì không tạo dòng hoa hồng; chỉ đơn từng giữ lại mới có dòng Đã hủy.
  if (spec.reason === "self_purchase" || spec.reason === "buyer_is_affiliate") return [];
  return lines.map((l, k) => {
    const rule = l.noRule === true ? undefined : ruleFor(l.productName, a.tier);
    const amount = rule === undefined ? undefined : Math.round((l.eligible * rule.rateBp) / 10_000);
    const c: Commission = {
      id: idOf(10_000 + n * 10 + k),
      orderId,
      orderCode: spec.code,
      orderItemId: itemIds[k] ?? orderId,
      affiliateId: a.id,
      affiliateCode: a.code ?? "",
      affiliateName: a.fullName,
      sku: l.sku,
      productName: l.productName,
      quantity: l.qty,
      eligibleAmount: l.eligible,
      ...(rule === undefined || amount === undefined ? {} : { rateBp: rule.rateBp, amount }),
      reversedAmount: 0,
      returnedQty: 0,
      status: "estimated",
      cancelReason: "",
      reviewStatus: review,
      createdAt,
    };
    COMMISSIONS.push(c);
    if (rule !== undefined) RULE_OF.set(c.id, rule.name);
    if (review === "rejected") {
      c.status = "cancelled";
      c.cancelReason = "attribution_rejected";
      return c;
    }
    if (days === undefined) return c;
    deliver(r, c, days);
    if (l.returned !== undefined) takeBack(r, c, l.returned, ago(days - 1));
    if (days > WAIT && review === "ok" && spec.returnOpen !== true) approveLine(r, c);
    return c;
  });
}

// Vòng đời một hoa hồng, như calc.Advance và State.Approve của máy chủ.

const netOf = (c: Commission) => (c.amount ?? 0) - c.reversedAmount;

/** Đơn giao xong cách đây `days` ngày: Dự kiến → Chờ duyệt. */
function deliver(r: FakeCtvRow, c: Commission, days: number) {
  if (c.amount === undefined || c.status !== "estimated") return;
  c.status = "pending";
  c.deliveredAt = ago(days);
  c.approveAfter = ago(days - WAIT);
  entry(r, "accrual", c.deliveredAt, c.orderCode, { pending: c.amount }, c.id);
}

/** Hết thời gian chờ: Chờ duyệt → Được duyệt, ghi vào đúng ngày hết hạn. */
function approveLine(r: FakeCtvRow, c: Commission) {
  if (c.status !== "pending" || c.approveAfter === undefined) return;
  c.status = "approved";
  c.approvedAt = c.approveAfter;
  entry(r, "approve", c.approvedAt, c.orderCode, { pending: -netOf(c), approved: netOf(c) }, c.id);
}

/** Khách trả tổng cộng `returned` chiếc; đã chi rồi thì thu hồi. */
function takeBack(r: FakeCtvRow, c: Commission, returned: number, at: string, reason = "") {
  if (c.amount === undefined || c.status === "estimated" || c.status === "cancelled") return;
  const target = Math.round((c.amount * returned) / c.quantity);
  const amount = target - c.reversedAmount;
  c.returnedQty = returned;
  c.reversedAmount = target;
  const why = returned === c.quantity ? "fully_returned" : "partially_returned";
  if (c.status === "pending") entry(r, "reversal", at, c.orderCode, { pending: -amount }, c.id, reason, undefined, why);
  else {
    const kind = c.status === "paid" ? "clawback" : "reversal";
    entry(r, kind, at, c.orderCode, { approved: -amount }, c.id, reason, undefined, why);
  }
  if (returned === c.quantity && c.status !== "paid") {
    c.status = "cancelled";
    c.cancelReason = "fully_returned";
    delete c.approveAfter;
    delete c.approvedAt;
  }
}

/** Kỳ chi đã qua: gom hoa hồng được duyệt từ lâu, đủ ngưỡng thì đã trả. */
function payOut(r: FakeCtvRow, cs: readonly Commission[]) {
  const due = cs.filter((c) => c.status === "approved" && Date.parse(c.approvedAt ?? "") < Date.now() - 20 * DAY);
  const ready = due.reduce((n, c) => n + (c.amount ?? 0) - c.reversedAmount, 0);
  if (ready < THRESHOLD) return;
  const tax = ready >= TAX_FROM ? Math.round(ready / 10) : 0;
  const paidAt = ago(18);
  for (const c of due) {
    c.status = "paid";
    c.paidAt = paidAt;
  }
  const mine = new Set(due.map((c) => c.id));
  PAST.push({
    row: r,
    gross: ready,
    tax,
    paidAt,
    items: r.ledger
      .filter((e) => e.approved > 0 && mine.has(ENTRY_OF.get(e.id) ?? ""))
      .map((e) => ({ id: e.id, amount: e.approved })),
  });
  entry(r, "payout", paidAt, "", { approved: -ready, paid: ready - tax, taxWithheld: tax });
}

function history(r: FakeCtvRow, i: number, joinedDays: number) {
  // Đơn đã giao, cũ trước. Người số dư âm chỉ có đơn cũ, đã trả hết rồi bị thu lại.
  const count = i === NEGATIVE ? 4 : i === TAXED ? 9 : i % 6;
  const orders = Array.from({ length: count }, (_, k) => ({
    code: `DH${String(30_000_000 + i * 100 + k)}`,
    daysAgo: Math.min(joinedDays - 1, (count - 1 - k) * 8 + 3 + (i % 5) + (i === NEGATIVE ? 45 : 0)),
    eligible: (150_000 + ((i * 37 + k * 53) % 20) * 35_000) * (i === TAXED ? 40 : 1),
  }));
  const made = orders.map((o) =>
    addOrder(r, { code: o.code, delivered: o.daysAgo, lines: [{ eligible: o.eligible }] }),
  );
  payOut(r, made.flat());
  const first = made[0]?.[0];
  if (i === NEGATIVE && first !== undefined)
    takeBack(r, first, first.quantity, ago(2), "Khách trả hàng sau khi đã chi");
  const recent = orders.filter((o) => o.daysAgo <= 30);
  r.ordersRecent = recent.length;
  r.deliveredRecent = recent.reduce((n, o) => n + o.eligible, 0);
  // Đơn chưa giao: chỉ người đang hoạt động, một số người.
  if (r.affiliate.status === "active" && i !== NEGATIVE && i % 4 === 1) {
    addOrder(r, { code: `DH${String(30_000_000 + i * 100 + 90)}`, lines: [{ eligible: 450_000 }] });
    r.ordersRecent += 1;
  }
  // Đơn cũ đã được duyệt mà chưa chi, để kỳ của tháng trước có khoản.
  if (r.affiliate.status !== "closed" && i !== NEGATIVE && (i === BIG || i === LONG || i % 3 !== 0))
    addOrder(r, {
      code: `DH${String(32_000_000 + i)}`,
      delivered: Math.min(joinedDays - 2, 52 + (i % 7)),
      // Vài đơn gắn tay, vài đơn từng giữ, để soát ở Kỳ chi.
      ...(i % 4 === 0 ? { source: "staff" as const, by: "Thu Hà", note: "Khách quên nhập mã, CTV gửi ảnh chat" } : {}),
      ...(i % 5 === 0 || i === BIG ? { released: true, by: "Thu Hà" } : {}),
      lines: [{ qty: 10, eligible: i === BIG ? 62_000_000 : 2_300_000 + (i % 9) * 410_000 }],
    });
  special(r, i);
  examples(r, i);
  r.ledger.sort((x, y) => x.createdAt.localeCompare(y.createdAt));
}

/** Các ca để soát Sổ hoa hồng và Cần xem. */
function special(r: FakeCtvRow, i: number) {
  if (i === activeAt(4)) {
    addOrder(r, { code: "DH31000001", placed: 1, lines: [{ eligible: 500_000, noRule: true }] });
    addOrder(r, { code: "DH31000002", placed: 2, lines: [{ eligible: 409_000 }] });
    addOrder(r, {
      code: "DH31000003",
      delivered: 5,
      lines: [409_000, 379_000, 419_000, 329_000, 399_000].map((eligible) => ({ eligible })),
    });
    addOrder(r, { code: "DH31000004", delivered: 6, lines: [{ eligible: 758_000, qty: 2, returned: 1 }] });
    addOrder(r, { code: "DH31000005", delivered: 20, returnOpen: true, lines: [{ eligible: 649_000 }] });
    addOrder(r, {
      code: "DH31000006",
      placed: 3,
      review: "rejected",
      reason: "manual",
      by: "Minh Anh",
      note: "Khách xác nhận tự tìm shop, không qua CTV",
      lines: [{ eligible: 329_000 }],
    });
    addOrder(r, {
      code: "DH31000007",
      delivered: 3,
      source: "staff",
      by: "Thu Hà",
      note: "Khách quên nhập mã, CTV gửi ảnh chat lúc khách đặt",
      lines: [{ eligible: 1_259_000 }],
    });
  }
  if (i === activeAt(5))
    addOrder(r, {
      code: "DH31000008",
      placed: 1,
      review: "held",
      reason: "same_address",
      lines: [{ eligible: 879_000 }],
    });
  if (i === activeAt(6))
    addOrder(r, {
      code: "DH31000009",
      delivered: 3,
      review: "held",
      reason: "burst",
      lines: [{ eligible: 379_000 }, { eligible: 419_000 }],
    });
  if (i === LONG)
    addOrder(r, {
      code: "DH31000010",
      placed: 4,
      review: "held",
      reason: "buyer_total",
      lines: [{ eligible: 98_765_000 }],
    });
  if (i === activeAt(7)) addOrder(r, { code: "DH31000011", placed: 5, lines: [{ eligible: 599_000, noRule: true }] });
}

/** Bảng ví dụ của việc 11: quần 879.000đ, hoa hồng 10%. Mã đơn DH330000xx. */
function examples(r: FakeCtvRow, i: number) {
  const pants = (qty = 1, eligible = 879_000 * qty) => [{ eligible, qty, item: 3 }];
  if (i === MAU) {
    const mom = { phone: "sdt-me", home: "nha-mau", name: "Trần Thị Mận" };
    addOrder(r, { code: "DH33000001", delivered: 4, lines: pants(1, 600_000), buyer: mom });
    const regular = { phone: "sdt-khach-quen", home: "nha-khach-quen", name: "Phạm Thu Cúc" };
    for (const k of [0, 1, 2, 3])
      addOrder(r, { code: `DH3300001${String(k)}`, delivered: 12 - k * 3, lines: pants(1, 500_000), buyer: regular });
    const big = { phone: "sdt-mua-lon", home: "nha-mua-lon", name: "Vũ Hồng Đào" };
    const held = { review: "held", reason: "buyer_total" } as const;
    addOrder(r, { code: "DH33000020", delivered: 3, lines: pants(1, 5_000_000), buyer: big, ...held });
    // Thử mua bằng SĐT của mình qua mã của Mẫu.
    addOrder(r, {
      code: "DH33000030",
      placed: 2,
      review: "rejected",
      reason: "buyer_is_affiliate",
      lines: pants(),
      buyer: { phone: "sdt-thu", home: "nha-thu", name: "Đặng Thị Sen" },
    });
    // Đơn đang giữ đem đổi size một chiếc: đơn đổi giữ theo.
    const swap = { phone: "sdt-doi-size", home: "nha-doi-size", name: "Bùi Thanh Trúc" };
    const back = [{ ...pants(4)[0], eligible: 879_000 * 4, returned: 1 }];
    addOrder(r, { code: "DH33000040", delivered: 5, lines: back, buyer: swap, ...held });
    addOrder(r, { code: "DH33000041", placed: 1, lines: pants(), buyer: swap, exchangeOf: "DH33000040", ...held });
    r.ordersRecent += 8;
    r.deliveredRecent += 600_000 + 2_000_000 + 5_000_000 + 879_000 * 3;
  }
  if (i === THU) {
    for (let k = 0; k < 50; k++)
      addOrder(r, {
        code: `DH33000${String(100 + k)}`,
        placed: 14 - k * 0.1,
        lines: pants(),
        buyer: { phone: `sdt-sim-${String(k)}`, home: "nha-thu", name: `Khách sim ${String(k + 1)}` },
        ...(k < 3 ? {} : { review: "held", reason: "buyer_total" }),
      });
    r.ordersRecent += 50;
  }
}

const last4 = (s: string) => s.slice(-4);
/** Bỏ dấu, hoa thường, khoảng trắng thừa: như textnorm.Fold của máy chủ. */
const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase().trim().replace(/\s+/gu, " ");

const PROFILE_BANKS = [
  ["970436", "Vietcombank"],
  ["970407", "Techcombank"],
  ["970422", "MBBank"],
] as const;

/** Số giấy tờ, số tài khoản bịa, bắt đầu bằng 000 để không trùng số thật nào. */
function buildProfile(i: number, name: string, verified: boolean, at: string): FullPayoutProfile {
  const idNumber = `000${String(100_000_000 + ((i * 7_919 + 4_821) % 99_999_999))}`;
  const taxCode = i % 4 === 1 ? `000${String(1_000_000 + i * 1_373)}` : idNumber;
  const bankAccount = `000${String(1_000_000_000 + ((i * 104_729 + 60_937) % 999_999_999))}`;
  const [bankBin, bankName] = PROFILE_BANKS[i % 3] ?? PROFILE_BANKS[0];
  // Vài người chưa duyệt dùng tài khoản của người khác.
  const accountHolder =
    !verified && i % 10 === 2 && i > 10 ? "TRAN VAN THU" : fold(name.replace(/\(.*\)/u, "")).toUpperCase();
  return {
    exists: true,
    verified,
    holderMatches: fold(accountHolder) === fold(name),
    taxCommitment: i % 4 === 1,
    idNumber,
    taxCode,
    bankAccount,
    idLast4: last4(idNumber),
    taxCodeLast4: last4(taxCode),
    bankLast4: last4(bankAccount),
    bankBin,
    bankName,
    accountHolder,
    updatedAt: at,
    ...(verified ? { verifiedAt: at } : {}),
    version: verified ? 2 : 1,
  };
}

function build(i: number, status: AffiliateStatus, erased = false): FakeCtvRow {
  const joinedDays = 2 + i * 3 + (status === "pending" ? 0 : 70);
  const name =
    i === LONG
      ? "Nguyễn Hoàng Phương Thảo Quỳnh Anh (kênh Sen Mặc Đẹp Mỗi Ngày ở Đà Nẵng)"
      : `${pick(FAMILY, i)} ${pick(MIDDLE, i * 5)} ${pick(GIVEN, i * 7 + 2)}`;
  const approved = status === "active" || status === "suspended" || status === "closed";
  const verified = approved || (status === "pending" && i % 3 === 0);
  const tier: AffiliateTier = i % 9 === 4 ? "koc" : i % 17 === 8 ? "strategic" : "ctv";
  const at = (d: number) => new Date(Date.now() - d * DAY).toISOString();
  const createdAt = at(joinedDays);
  const row: FakeCtvRow = {
    affiliate: {
      id: idOf(erased ? 900 + i : i),
      ...(approved ? { code: codeOf(name), approvedAt: at(joinedDays - 1) } : {}),
      fullName: name,
      // Xóa chỉ gắn cờ: SĐT, email vẫn lưu, câu trả lời (view) không đưa ra.
      ...(erased ? { erasedAt: at(5) } : {}),
      phone: `+849${String(10_000_000 + (((erased ? 900 + i : i) * 7_654_321) % 89_999_999))}`,
      ...(i % 4 === 0 ? {} : { email: `ctv${String(i)}@vidu.test` }),
      channels: `https://tiktok.com/@kenh-thu-${String(i)}`,
      tier,
      status,
      statusReason:
        status === "closed" || status === "suspended" || status === "rejected" ? "Lý do giả để xem màn" : "",
      appliedVia: i % 3 === 1 ? "staff" : "web",
      identityVerified: verified,
      ...(verified ? { identityMethod: "video_call", identityVerifiedAt: at(joinedDays - 1) } : {}),
      termsAccepted: approved && i % 8 !== 5,
      createdAt,
      version: 1,
    },
    profile: approved && i % 7 !== 3 ? buildProfile(i, name, i % 5 !== 2, at(joinedDays - 1)) : null,
    ledger: [],
    ordersRecent: 0,
    deliveredRecent: 0,
  };
  // Hồ sơ duyệt từ trước khi máy chủ giữ lý do: biết ai duyệt, không có lý do.
  if (row.profile?.verified === true) row.approval = { verifiedBy: OTHER, verifiedByName: "Thu Hà" };
  if (approved && !erased) history(row, i, joinedDays);
  return row;
}

const SO = process.env.CRM_CTV_SO;
const all = STATUSES.map((s, i) => build(i, s));
// Trùng CCCD thì không duyệt được; trùng tài khoản chỉ cảnh báo. Cả hai trùng với "Mẫu".
{
  const from = all[MAU]?.profile;
  const [sameId, sameBank] = [all[SAME_ID]?.profile, all[SAME_BANK]?.profile];
  if (from && sameId && sameBank) {
    Object.assign(sameId, { idNumber: from.idNumber, idLast4: from.idLast4 });
    Object.assign(sameBank, {
      bankAccount: from.bankAccount,
      bankLast4: from.bankLast4,
      bankBin: from.bankBin,
      bankName: from.bankName,
    });
  }
}
/** Mới đăng ký trước. */
export const CTV_ROWS: FakeCtvRow[] = (
  SO === "0" || SO === "1" ? all.slice(0, Number(SO)) : [...all, build(20, "closed", true), build(41, "rejected", true)]
).sort((a, b) => b.affiliate.createdAt.localeCompare(a.affiliate.createdAt));

/** Hồ sơ trả ra: đã xóa thì không có SĐT, email, kênh, ghi chú xác thực (affiliateOut). */
function view(a: Affiliate): Affiliate {
  if (a.erasedAt === undefined) return a;
  const out = { ...a };
  delete out.phone;
  delete out.email;
  delete out.channels;
  delete out.identityNote;
  return out;
}

const listItem = (r: FakeCtvRow): AffiliateListItem => {
  const b = balancesOf(r);
  return {
    ...view(r.affiliate),
    hasProfile: r.profile !== null,
    profileVerified: r.profile?.verified ?? false,
    pending: b.pending - heldOf(r).pending,
    approved: b.approved,
    ordersRecent: r.ordersRecent,
    deliveredRecent: r.deliveredRecent,
  };
};

export interface Answer {
  status: number;
  body: unknown;
  /** Không bao giờ trả lời. */
  hang?: boolean;
  /** Tệp tải xuống: trả nguyên chuỗi này thay cho body JSON. */
  raw?: string;
  headers?: Record<string, string>;
}

/** Phần trả lời của một nhóm đường API; undefined: không phải đường của nhóm. `once`: khóa chống trùng. */
export type Handle = (
  method: string,
  path: string,
  q: URLSearchParams,
  body: Record<string, unknown>,
  thu: readonly string[],
  once: (work: () => Answer) => Answer,
) => Answer | undefined;
const fail = (status: number, error: string, more: Record<string, unknown> = {}): Answer => ({
  status,
  body: { error, request_id: "gia-1", ...more },
});

function list(q: URLSearchParams): Answer {
  const text = (q.get("q") ?? "").trim().toLowerCase();
  const found = CTV_ROWS.filter(
    ({ affiliate: a }) =>
      (a.erasedAt !== undefined) === (q.get("erased") === "true") &&
      (q.get("tier") === null || a.tier === q.get("tier")) &&
      (text === "" || a.fullName.toLowerCase().includes(text) || (a.code ?? "").toLowerCase().includes(text)),
  );
  const counts: Record<string, number> = {};
  for (const r of found) counts[r.affiliate.status] = (counts[r.affiliate.status] ?? 0) + 1;
  const status = q.get("status");
  const rows = found.filter((r) => status === null || r.affiliate.status === status);
  const start = Number(q.get("cursor") ?? 0);
  const end = start + Number(q.get("limit") ?? 50);
  return {
    status: 200,
    body: {
      items: rows.slice(start, end).map(listItem),
      counts,
      total: rows.length,
      ...(end < rows.length ? { nextCursor: String(end) } : {}),
    },
  };
}

function create(body: Record<string, unknown>): Answer {
  const phone = normPhone(body.phone);
  if (phone === null) return fail(422, "invalid_phone");
  const owner = CTV_ROWS.find((r) => r.affiliate.phone === phone && r.affiliate.erasedAt === undefined);
  if (owner !== undefined) return fail(409, "affiliate_phone_taken", { affiliateId: owner.affiliate.id });
  const tier = body.tier === "koc" || body.tier === "strategic" ? body.tier : "ctv";
  const affiliate: Affiliate = {
    id: idOf(1_000 + CTV_ROWS.length),
    fullName: String(body.fullName),
    phone,
    ...(typeof body.email === "string" ? { email: body.email } : {}),
    ...(typeof body.channels === "string" ? { channels: body.channels } : {}),
    tier,
    status: "pending",
    statusReason: "",
    appliedVia: "staff",
    identityVerified: false,
    termsAccepted: false,
    createdAt: new Date().toISOString(),
    version: 1,
  };
  CTV_ROWS.unshift({
    affiliate,
    profile: null,
    ledger: [],
    ordersRecent: 0,
    deliveredRecent: 0,
  });
  return { status: 201, body: affiliate };
}

/** Sửa hồ sơ (Writer.Update): thay cả năm ô; đổi họ tên hay SĐT thì mất xác thực danh tính. */
function update(r: FakeCtvRow, body: Record<string, unknown>): Answer {
  const fullName = text(body.fullName).replace(/\s+/gu, " ");
  const email = text(body.email);
  const channels = text(body.channels);
  const phone = normPhone(body.phone);
  if (phone === null) return fail(422, "invalid_phone");
  if (length(fullName) < 2 || length(fullName) > 120 || length(channels) > 1000) return fail(422, "invalid_input");
  const old = stale(r, body);
  if (old !== undefined) return old;
  const a = r.affiliate;
  if (a.erasedAt !== undefined) return fail(422, "invalid_transition");
  const owner = CTV_ROWS.find((x) => x !== r && x.affiliate.phone === phone && x.affiliate.erasedAt === undefined);
  if (owner !== undefined) return fail(409, "affiliate_phone_taken", { affiliateId: owner.affiliate.id });
  const tier = body.tier === "koc" || body.tier === "strategic" ? body.tier : "ctv";
  const next: Affiliate = { ...a, fullName, phone, tier };
  if (email === "") delete next.email;
  else next.email = email;
  if (channels === "") delete next.channels;
  else next.channels = channels;
  if (fullName !== a.fullName || phone !== a.phone) {
    next.identityVerified = false;
    delete next.identityMethod;
    delete next.identityNote;
    delete next.identityVerifiedAt;
  }
  if (r.profile !== null) r.profile = { ...r.profile, holderMatches: fold(r.profile.accountHolder) === fold(fullName) };
  return save(r, next);
}

/** Hồ sơ nhận tiền dạng che: chỉ 4 số cuối. */
function profileOf({ profile: p }: FakeCtvRow): MaskedPayoutProfile {
  if (p === null) {
    return {
      exists: false,
      verified: false,
      holderMatches: false,
      taxCommitment: false,
      idLast4: "",
      taxCodeLast4: "",
      bankLast4: "",
      bankBin: "",
      bankName: "",
      accountHolder: "",
      version: 0,
    };
  }
  const out: MaskedPayoutProfile & Partial<FullPayoutProfile> = { ...p };
  delete out.idNumber;
  delete out.taxCode;
  delete out.bankAccount;
  return out;
}

/** Link CTV tự tạo trên website: chỉ người đã có mã, một số người. */
function linksOf(r: FakeCtvRow): WebAffiliateLink[] {
  const n = Number.parseInt(r.affiliate.id.slice(-12), 16);
  if (r.affiliate.code === undefined || r.affiliate.erasedAt !== undefined || n % 3 === 0) return [];
  return [
    ["/san-pham/dam-lua-co-v-tay-lo", "Đầm lụa cổ V", 128],
    ["/bo-suu-tap/cong-so", "", 0],
  ]
    .slice(0, n % 3)
    .map(([path, label, clicks], k) => ({
      id: `${r.affiliate.id}-${String(k)}`,
      landingPath: String(path),
      label: String(label),
      clicks30d: Number(clicks),
      createdAt: r.affiliate.createdAt,
    }));
}

/** Hồ sơ khác (chưa xóa) có thông tin nhận tiền trùng theo `same`. */
const sharing = (r: FakeCtvRow, same: (p: FullPayoutProfile, mine: FullPayoutProfile) => boolean) =>
  CTV_ROWS.filter(
    (x) =>
      x !== r &&
      x.affiliate.erasedAt === undefined &&
      x.profile !== null &&
      r.profile !== null &&
      same(x.profile, r.profile),
  );

/** Hồ sơ cho nhân viên: thêm ai duyệt và lý do; CTV đã xóa thì không trả lý do (staffProfileOut của máy chủ). */
function staffProfileOf(r: FakeCtvRow): StaffPayoutProfile {
  const sharedBank = sharing(r, (p, mine) => p.bankAccount === mine.bankAccount && p.bankBin === mine.bankBin).map(
    ({ affiliate: a }) => ({ affiliateId: a.id, ...(a.code === undefined ? {} : { affiliateCode: a.code }) }),
  );
  const out: StaffPayoutProfile = {
    ...profileOf(r),
    ...r.approval,
    ...(sharedBank.length === 0 ? {} : { sharedBank }),
  };
  if (r.affiliate.erasedAt !== undefined) delete out.approveNote;
  return out;
}

const heldOf = (r: FakeCtvRow) => {
  const sum = (status: Commission["status"]) =>
    COMMISSIONS.filter(
      (c) => c.affiliateId === r.affiliate.id && c.status === status && c.reviewStatus === "held",
    ).reduce((n, c) => n + (c.amount ?? 0) - c.reversedAmount, 0);
  return { estimated: sum("estimated"), pending: sum("pending") };
};

const detail = (r: FakeCtvRow): AffiliateDetail => ({
  websiteDomain: "web.elimaz.com.vn",
  affiliate: view(r.affiliate),
  balances: balancesOf(r),
  held: heldOf(r),
  profile: staffProfileOf(r),
  links: linksOf(r),
});

function ledger(r: FakeCtvRow, q: URLSearchParams): Answer {
  const rows = [...r.ledger].reverse();
  const start = Number(q.get("cursor") ?? 0);
  const end = start + Math.min(Math.max(Number(q.get("limit") ?? 50), 1), 100);
  return {
    status: 200,
    body: {
      items: rows.slice(start, end),
      balances: balancesOf(r),
      ...(end < rows.length ? { nextCursor: String(end) } : {}),
    },
  };
}

// Sổ hoa hồng, Cần xem (plan việc 4).

const newest = (a: { createdAt: string; id: string }, b: { createdAt: string; id: string }) =>
  b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);

function page<T>(rows: readonly T[], q: URLSearchParams, size = 50) {
  const start = Number(q.get("cursor") ?? 0);
  const end = start + Number(q.get("limit") ?? size);
  return { items: rows.slice(start, end), ...(end < rows.length ? { nextCursor: String(end) } : {}) };
}

const filtered = (q: URLSearchParams) => {
  const text = (q.get("q") ?? "").trim().toLowerCase();
  return COMMISSIONS.filter(
    (c) =>
      (q.get("status") === null || c.status === q.get("status")) &&
      (q.get("affiliateId") === null || c.affiliateId === q.get("affiliateId")) &&
      (q.get("orderId") === null || c.orderId === q.get("orderId")) &&
      (q.get("missingRule") !== "true" || (c.amount === undefined && c.status !== "cancelled")) &&
      (text === "" || c.orderCode.toLowerCase().includes(text) || c.affiliateCode.toLowerCase().includes(text)),
  ).sort(newest);
};

const attributionView = (a: Attr): Attribution => ({
  ...a,
  commission: COMMISSIONS.filter(
    (c) => c.orderId === a.orderId && c.affiliateId === a.affiliateId && c.status !== "cancelled",
  ).reduce((n, c) => n + (c.amount ?? 0) - c.reversedAmount, 0),
});

function commissionDetail(c: Commission): Answer {
  const row = CTV_ROWS.find((r) => r.affiliate.id === c.affiliateId);
  const attribution = ATTRIBUTIONS.find((a) => a.orderId === c.orderId);
  if (row === undefined || attribution === undefined) return fail(404, "not_found");
  const ruleName = RULE_OF.get(c.id);
  return {
    status: 200,
    body: {
      ...(ruleName === undefined ? {} : { ruleName }),
      commission: c,
      attribution: attributionView(attribution),
      ledger: row.ledger.filter((e) => ENTRY_OF.get(e.id) === c.id).reverse(),
      payouts: KY_CHI.payoutsOf(c.id),
    },
  };
}

/** Writer.ReviewAttribution: cùng thứ tự kiểm (lý do, còn giữ, version). */
function review(a: Attr, release: boolean, reason: string, by: string): Answer {
  if (length(reason) > 500 || (!release && length(reason) < 3)) return fail(422, "invalid_input");
  if (a.reviewStatus !== "held") return fail(422, "invalid_transition");
  // Đơn đổi giữ theo đơn gốc: xử lý ở đơn gốc.
  const from = ATTRIBUTIONS.find((x) => x.orderId === EXCHANGES.get(a.orderId));
  if (from?.reviewStatus === "held") return fail(422, "invalid_transition");
  return decide(a, release, reason, by);
}

/** Writer.SetOrderAttribution khi bỏ CTV: hoa hồng của đơn về 0, khoản đã duyệt hay đã trả thì thu lại. */
const drop = (a: Attr, reason: string, by: string): Answer => decide(a, false, reason, by);

function decide(a: Attr, release: boolean, reason: string, by: string): Answer {
  if (release) RELEASED.add(a.orderId);
  a.reviewStatus = release ? "ok" : "rejected";
  a.reviewReason = release ? "" : "manual";
  a.reviewNote = reason;
  a.reviewedByName = by;
  a.reviewedAt = new Date().toISOString();
  a.version += 1;
  const row = CTV_ROWS.find((r) => r.affiliate.id === a.affiliateId);
  for (const c of COMMISSIONS.filter((x) => x.orderId === a.orderId)) {
    c.reviewStatus = a.reviewStatus;
    if (release || c.status === "cancelled") continue;
    const net = (c.amount ?? 0) - c.reversedAmount;
    const from = c.status === "pending" ? { pending: -net } : c.status === "estimated" ? null : { approved: -net };
    if (row !== undefined && from !== null)
      entry(row, "reversal", a.reviewedAt, c.orderCode, from, c.id, "", undefined, "attribution_rejected");
    c.status = "cancelled";
    c.cancelReason = "attribution_rejected";
    delete c.approveAfter;
  }
  for (const x of ATTRIBUTIONS.filter((y) => y.reviewStatus === "held" && EXCHANGES.get(y.orderId) === a.orderId))
    review(x, release, reason, by);
  return { status: 200, body: attributionView(a) };
}

/** Các đơn cùng SĐT hay cùng địa chỉ nhận qua một CTV, trong số ngày của mốc tới đơn đang xét (BuyerOrders). */
function buyerOf(orderId: string, affiliateId: string): AttributionBuyer {
  const { buyerHoldAmount = 0, buyerHoldDays = 0 } = ctvSettings();
  const key = BUYERS.get(orderId);
  const at = Date.parse(orderFacts(orderId)?.createdAt ?? "");
  const amountOf = (id: string) => {
    const mine = COMMISSIONS.filter((c) => c.orderId === id && c.status !== "cancelled");
    if (mine.length === 0) return (orderFacts(id)?.lines ?? []).reduce((n, l) => n + l.eligible, 0);
    return mine.reduce((n, c) => n + c.eligibleAmount - (c.eligibleAmount * c.returnedQty) / c.quantity, 0);
  };
  const orders = ATTRIBUTIONS.filter((a) => {
    const b = BUYERS.get(a.orderId);
    const t = Date.parse(a.attributedAt);
    if (a.orderId === orderId) return true;
    return (
      a.affiliateId === affiliateId &&
      a.reviewStatus !== "rejected" &&
      t <= at &&
      t > at - buyerHoldDays * DAY &&
      b !== undefined &&
      (b.phone === key?.phone || b.home === key?.home)
    );
  })
    .sort((a, b) => b.attributedAt.localeCompare(a.attributedAt))
    .map((a) => ({
      orderId: a.orderId,
      orderCode: a.orderCode,
      createdAt: a.attributedAt,
      amount: amountOf(a.orderId),
      samePhone: BUYERS.get(a.orderId)?.phone === key?.phone,
      sameAddress: BUYERS.get(a.orderId)?.home === key?.home,
      reviewStatus: a.reviewStatus,
      isCurrent: a.orderId === orderId,
    }));
  const own = orders.some((o) => o.isCurrent) ? 0 : amountOf(orderId);
  return {
    total: orders.reduce((n, o) => n + o.amount, own),
    holdAmount: buyerHoldAmount,
    holdDays: buyerHoldDays,
    orders: orders.slice(0, 50),
    orderCount: orders.length,
  };
}

/** Gắn hay đổi CTV của một đơn: trừ hết ở CTV cũ, tính lại từng món cho CTV mới (SetOrderAttribution). */
function attach(r: FakeCtvRow, orderId: string, reason: string, by: string) {
  const facts = orderFacts(orderId);
  if (facts === undefined) return;
  const now = new Date().toISOString();
  const old = COMMISSIONS.filter((c) => c.orderId === orderId && c.status !== "cancelled");
  for (const c of old) {
    const row = CTV_ROWS.find((x) => x.affiliate.id === c.affiliateId);
    const net = netOf(c);
    const why = [c.id, "", undefined, "attribution_changed"] as const;
    if (row !== undefined && c.status === "pending")
      entry(row, "reversal", now, c.orderCode, { pending: -net }, ...why);
    else if (row !== undefined && c.status !== "estimated")
      entry(row, c.status === "paid" ? "clawback" : "reversal", now, c.orderCode, { approved: -net }, ...why);
    c.status = "cancelled";
    c.cancelReason = "attribution_changed";
  }
  const a = r.affiliate;
  const patch = {
    affiliateId: a.id,
    affiliateCode: a.code ?? "",
    affiliateName: a.fullName,
    sourceType: "staff" as const,
    reviewStatus: "ok" as const,
    reviewReason: "",
    reviewNote: reason,
    reviewedByName: by,
    reviewedAt: now,
  };
  const n = ++orderNo;
  const had = ATTRIBUTIONS.find((x) => x.orderId === orderId);
  if (had !== undefined) Object.assign(had, patch, { version: had.version + 1 });
  else
    ATTRIBUTIONS.push({
      id: idOf(2_000 + n),
      orderId,
      orderCode: facts.code,
      orderStatus: facts.status,
      model: "last_click",
      windowDays: 7,
      attributedAt: facts.createdAt,
      grandTotal: facts.lines.reduce((x, l) => x + l.eligible, 0),
      version: 1,
      ...patch,
    });
  facts.lines.forEach((l, k) => {
    const rule = ruleFor(l.name, a.tier);
    const c: Commission = {
      id: idOf(10_000 + n * 10 + k),
      orderId,
      orderCode: facts.code,
      orderItemId: l.id,
      affiliateId: a.id,
      affiliateCode: a.code ?? "",
      affiliateName: a.fullName,
      sku: l.sku,
      productName: l.name,
      quantity: l.qty,
      eligibleAmount: l.eligible,
      rateBp: rule.rateBp,
      amount: Math.round((l.eligible * rule.rateBp) / 10_000),
      reversedAmount: 0,
      returnedQty: 0,
      status: facts.status === "cancelled" || facts.status === "returned" ? "cancelled" : "estimated",
      cancelReason: "",
      reviewStatus: "ok",
      createdAt: facts.createdAt,
    };
    COMMISSIONS.push(c);
    RULE_OF.set(c.id, rule.name);
    if (facts.status === "delivered") deliver(r, c, 0);
  });
}

/** Bốn số soát của một khoản chi: số đơn, số người nhận, đơn gắn tay, đơn từng giữ. */
function countsOf(ids: ReadonlySet<string>): ReviewCounts {
  const orders = new Set(COMMISSIONS.filter((c) => ids.has(c.id)).map((c) => c.orderId));
  const of = ATTRIBUTIONS.filter((a) => orders.has(a.orderId));
  return {
    orderCount: orders.size,
    recipientCount: new Set([...orders].map((o) => BUYERS.get(o)?.phone ?? o)).size,
    staffAssignedCount: of.filter((a) => a.sourceType === "staff").length,
    releasedCount: of.filter((a) => RELEASED.has(a.orderId)).length,
  };
}

/** Tệp giả: chữ ngăn bằng tab, chỉ để thử nút tải. */
function exportFile(q: URLSearchParams): Answer {
  const rows = filtered(q)
    .slice(0, 20_000)
    .map((c) =>
      [c.orderCode, c.affiliateCode, c.sku, c.quantity, c.eligibleAmount, c.amount ?? "", c.status].join("\t"),
    );
  const name = `so-hoa-hong-${new Date().toISOString().slice(0, 10)}.xlsx`;
  return {
    status: 200,
    body: null,
    raw: rows.join("\n"),
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}"`,
    },
  };
}

/**
 * Đường của Sổ hoa hồng và Cần xem. ?thu= trên màn: rong, loi-so, loi-xem, cam (403), cham (đang tải), con-trang (Cần
 * xem còn trang sau), la-thu-ha (nhân viên, không phải Chủ shop), nguoi-khac (người khác xử lý trước), lech.
 */
function money(
  method: string,
  path: string,
  q: URLSearchParams,
  body: Record<string, unknown>,
  thu: readonly string[],
  idem: string | undefined,
): Answer | undefined {
  const match = /^\/affiliate-(commissions|attributions)(\/.*)?$/u.exec(path);
  if (match === null) return undefined;
  const [, kind, rest = ""] = match;
  if (method === "GET") {
    if (thu.includes("cham")) return { status: 200, body: null, hang: true };
    if (thu.includes("cam")) return fail(403, "forbidden");
    if (thu.includes("loi-so") && kind === "commissions" && q.get("missingRule") === null) return fail(500, "internal");
    if (thu.includes("loi-xem") && (kind === "attributions" || q.get("missingRule") === "true"))
      return fail(500, "internal");
  }
  const empty = thu.includes("rong");
  if (thu.includes("con-trang")) q.set("limit", "1");
  if (kind === "commissions") {
    if (rest === "") {
      const rows = empty ? [] : filtered(q);
      return { status: 200, body: { ...page(rows, q), total: rows.length } };
    }
    if (rest === "/export") return exportFile(q);
    const c = COMMISSIONS.find((x) => `/${x.id}` === rest);
    return c === undefined ? fail(404, "not_found") : commissionDetail(c);
  }
  if (rest === "") {
    const rows = empty
      ? []
      : ATTRIBUTIONS.filter((a) => q.get("reviewStatus") === null || a.reviewStatus === q.get("reviewStatus")).sort(
          (a, b) => b.attributedAt.localeCompare(a.attributedAt),
        );
    const got = page(rows, q);
    return { status: 200, body: { ...got, items: got.items.map(attributionView) } };
  }
  const byOrder = /^\/by-order\/([^/]+)$/u.exec(rest)?.[1];
  if (byOrder !== undefined) {
    const a = ATTRIBUTIONS.find((x) => x.orderId === byOrder);
    if (method === "PUT" && a !== undefined) {
      if (thu.includes("khoa-don")) return fail(422, "attribution_locked");
      return once(idem, () => {
        if (length(text(body.reason)) < 10) return fail(422, "invalid_input");
        if (body.version !== a.version) return fail(409, "version_conflict");
        return drop(a, text(body.reason), nameOf(thu));
      });
    }
    return a === undefined ? fail(404, "not_found") : { status: 200, body: attributionView(a) };
  }
  const id = /^\/([^/]+)\/review$/u.exec(rest)?.[1];
  const a = ATTRIBUTIONS.find((x) => x.id === id);
  if (method !== "POST" || id === undefined) return undefined;
  if (a === undefined) return fail(404, "not_found");
  const need = body.release === true ? "affiliate.attribution.release" : "affiliate.attribution.manage";
  if (thu.includes(`bo-${need}`)) return fail(403, "forbidden");
  return once(idem, () => {
    if (thu.includes("nguoi-khac") && a.reviewStatus === "held")
      review(a, false, "Khách báo không đặt đơn này", "Minh Anh");
    if (body.version !== a.version && a.reviewStatus === "held") return fail(409, "version_conflict");
    return review(a, body.release === true, text(body.reason), nameOf(thu));
  });
}

/** Người đang đăng nhập trên màn: ?thu=la-thu-ha là Thu Hà. */
const OWNER = "Quyên";
const nameOf = (thu: readonly string[]) => (thu.includes("la-thu-ha") ? "Thu Hà" : OWNER);

// Các thao tác: cùng thứ tự kiểm và mã lỗi của internal/modules/affiliate.

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const length = (s: string) => Array.from(s).length;

const pilotFull = () => {
  const s = ctvSettings();
  return s.mode !== "on" && (s.activeCount ?? 0) >= s.pilotMaxActive;
};

/** Mã do nhân viên đặt, hay tự sinh; mã đã từng dùng không cấp lại. */
function assignCode(a: Affiliate, raw: unknown): { code: string } | Answer {
  const code = text(raw).toUpperCase();
  if (code === "") return { code: codeOf(a.fullName) };
  if (!/^[A-Z0-9]{4,12}$/u.test(code)) return fail(422, "invalid_input");
  if (USED.has(code)) return fail(409, "code_taken");
  USED.add(code);
  return { code };
}

/** Lưu hồ sơ: tăng version. */
function save(r: FakeCtvRow, next: Affiliate): Answer {
  r.affiliate = { ...next, version: r.affiliate.version + 1 };
  return { status: 200, body: view(r.affiliate) };
}

const stale = (r: FakeCtvRow, body: Record<string, unknown>) =>
  body.version === r.affiliate.version ? undefined : fail(409, "version_conflict");

/** Như hasLongNumber của internal/modules/affiliate/affiliates.go. */
const hasLongNumber = (s: string) => /[0-9]{9,}/u.test(s.replace(/[.\p{White_Space}\p{Pd}]/gu, ""));

function verify(r: FakeCtvRow, body: Record<string, unknown>): Answer {
  const method = text(body.method);
  const note = text(body.note);
  if (!["in_person", "video_call", "vneid", "other"].includes(method)) return fail(422, "invalid_input");
  if (length(note) > 200 || hasLongNumber(note)) return fail(422, "invalid_input");
  const old = stale(r, body);
  if (old !== undefined) return old;
  const a = r.affiliate;
  if (a.status === "closed" || a.status === "rejected") return fail(422, "invalid_transition");
  const next: Affiliate = {
    ...a,
    identityVerified: true,
    identityMethod: method,
    identityVerifiedAt: new Date().toISOString(),
  };
  if (note === "") delete next.identityNote;
  else next.identityNote = note;
  return save(r, next);
}

function approve(r: FakeCtvRow, body: Record<string, unknown>): Answer {
  if (pilotFull()) return fail(422, "pilot_full");
  const old = stale(r, body);
  if (old !== undefined) return old;
  const a = r.affiliate;
  if (a.status !== "pending") return fail(422, "invalid_transition");
  const tier = text(body.tier) === "" ? a.tier : text(body.tier);
  if (tier !== "ctv" && tier !== "koc" && tier !== "strategic") return fail(422, "tier_closed");
  const got = assignCode(a, body.code);
  if ("status" in got) return got;
  return save(r, {
    ...a,
    tier,
    code: got.code,
    status: "active",
    statusReason: "",
    approvedAt: new Date().toISOString(),
  });
}

const FROM: Readonly<Record<string, readonly AffiliateStatus[]>> = {
  rejected: ["pending"],
  suspended: ["active"],
  active: ["suspended"],
  closed: ["pending", "active", "suspended"],
};

function setStatus(r: FakeCtvRow, body: Record<string, unknown>): Answer {
  const to = text(body.status);
  const reason = text(body.reason);
  if (length(reason) > 500 || (to !== "active" && length(reason) < 3)) return fail(422, "invalid_input");
  if (to === "active" && pilotFull()) return fail(422, "pilot_full");
  const old = stale(r, body);
  if (old !== undefined) return old;
  if (FROM[to]?.includes(r.affiliate.status) !== true) return fail(422, "invalid_transition");
  return save(r, { ...r.affiliate, status: to as AffiliateStatus, statusReason: reason });
}

function changeCode(r: FakeCtvRow, body: Record<string, unknown>): Answer {
  const old = stale(r, body);
  if (old !== undefined) return old;
  const a = r.affiliate;
  if (a.status !== "active" && a.status !== "suspended") return fail(422, "invalid_transition");
  const got = assignCode(a, body.code);
  if ("status" in got) return got;
  return save(r, { ...a, code: got.code });
}

function adjust(r: FakeCtvRow, body: Record<string, unknown>, by: string): Answer {
  const amount = Number(body.amount);
  const reason = text(body.reason);
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 50_000_000) return fail(422, "invalid_input");
  if (length(reason) < 10 || length(reason) > 500) return fail(422, "invalid_input");
  // Cộng tiền cần người thứ hai: chỉ Chủ shop ghi thẳng (CTV-8).
  if (amount > 0 && by !== OWNER) return fail(409, "approval_required");
  addAdjustment(r, amount, reason, by);
  return { status: 201, body: balancesOf(r) };
}

function addAdjustment(r: FakeCtvRow, amount: number, reason: string, by: string) {
  r.ledger.push({
    id: `${r.affiliate.id}-${String(r.ledger.length)}`,
    kind: "adjustment",
    reason,
    actorType: "staff",
    actorName: by,
    createdAt: new Date().toISOString(),
    orderCode: "",
    pending: 0,
    approved: amount,
    paid: 0,
    taxWithheld: 0,
  });
}

/** Xóa là gắn cờ (chủ shop 24/12; máy chủ đổi theo ở việc 9): dữ liệu còn nguyên. */
function erase(r: FakeCtvRow, body: Record<string, unknown>): Answer {
  const old = stale(r, body);
  if (old !== undefined) return old;
  const a = r.affiliate;
  if (a.status !== "closed" && a.status !== "rejected") return fail(422, "invalid_transition");
  if (a.erasedAt !== undefined) return { status: 200, body: view(a) };
  const b = balancesOf(r);
  if (b.pending !== 0 || b.approved !== 0 || b.estimated !== 0) return fail(422, "balance_open");
  return save(r, { ...a, erasedAt: new Date().toISOString() });
}

/** Lưu hồ sơ nhận tiền (Writer.PutProfile): lần sửa nào cũng bỏ dấu đã duyệt. */
function putProfile(r: FakeCtvRow, body: Record<string, unknown>, by: string): Answer {
  const idNumber = String(body.idNumber);
  const bankAccount = String(body.bankAccount);
  const bankBin = String(body.bankBin);
  const tax = text(body.taxCode);
  const [bankName, accountHolder] = [body.bankName, body.accountHolder].map((v) => text(v).replace(/\s+/gu, " "));
  const named = (v: string | undefined): v is string => v !== undefined && v !== "" && Buffer.byteLength(v) <= 120;
  if (
    !/^\d{12}$/u.test(idNumber) ||
    !/^(\d{10}|\d{13})?$/u.test(tax) ||
    !/^\d{6}$/u.test(bankBin) ||
    !/^\d{6,20}$/u.test(bankAccount) ||
    !named(bankName) ||
    !named(accountHolder)
  )
    return fail(422, "invalid_input");
  const a = r.affiliate;
  if (a.erasedAt !== undefined || a.status === "closed" || a.status === "rejected")
    return fail(422, "invalid_transition");
  const taxCode = tax === "" ? idNumber : tax;
  delete r.approval;
  r.enteredBy = by;
  r.profile = {
    exists: true,
    verified: false,
    holderMatches: fold(accountHolder) === fold(a.fullName),
    taxCommitment: body.taxCommitment === true,
    idNumber,
    taxCode,
    bankAccount,
    idLast4: last4(idNumber),
    taxCodeLast4: last4(taxCode),
    bankLast4: last4(bankAccount),
    bankBin,
    bankName,
    accountHolder,
    updatedAt: new Date().toISOString(),
    version: (r.profile?.version ?? 0) + 1,
  };
  return { status: 200, body: profileOf(r) };
}

function verifyProfile(r: FakeCtvRow, body: Record<string, unknown>, by: string): Answer {
  const reason = text(body.reason);
  if (length(reason) > 500 || hasLongNumber(reason)) return fail(422, "invalid_input");
  if (r.affiliate.erasedAt !== undefined) return fail(422, "invalid_transition");
  const p = r.profile;
  if (p === null) return fail(404, "not_found");
  if (p.version !== body.version) return fail(409, "version_conflict");
  if (!p.holderMatches && length(reason) < 10) return fail(422, "holder_mismatch");
  if (by !== OWNER && r.enteredBy === by) return fail(403, "self_approval");
  const twin = sharing(r, (x, mine) => x.idNumber === mine.idNumber).find(({ affiliate: a }) =>
    ["pending", "active", "suspended"].includes(a.status),
  );
  if (twin !== undefined) {
    const { id, code } = twin.affiliate;
    return fail(409, "duplicate_identity", { affiliateId: id, ...(code === undefined ? {} : { affiliateCode: code }) });
  }
  const now = new Date().toISOString();
  r.profile = { ...p, verified: true, verifiedAt: now, updatedAt: now, version: p.version + 1 };
  r.approval = {
    ...(reason === "" ? {} : { approveNote: reason }),
    verifiedBy: by === "Thu Hà" ? OTHER : ME,
    verifiedByName: by,
  };
  const a = r.affiliate;
  if (!a.identityVerified && ["pending", "active", "suspended"].includes(a.status) && p.holderMatches)
    save(r, {
      ...a,
      identityVerified: true,
      identityMethod: "other",
      identityNote: "Kiểm cùng lúc duyệt thông tin nhận tiền",
      identityVerifiedAt: now,
    });
  return { status: 200, body: staffProfileOf(r) };
}

/** Số đầy đủ, chỉ đường này trả ra; không lưu câu trả lời: gửi lại cùng khóa thì 409 (no-replay). */
function reveal(r: FakeCtvRow, idem: string | undefined): Answer {
  const key = idem ?? "";
  const seen = SEEN.get(key);
  if (seen !== undefined) return seen;
  if (r.profile === null) return fail(404, "not_found");
  if (key !== "") SEEN.set(key, fail(409, "already_processed"));
  return { status: 200, body: r.profile };
}

const CAI_DAT = caiDatGia({
  rows: CTV_ROWS,
  trialClosed: () =>
    (KY_CHI.handle("GET", "/affiliate-payout-runs", {}, [], (work) => work())?.body as PayoutRunList).items.some(
      (r) => r.kind === "trial" && r.status === "closed",
    ),
});
const ctvSettings = (thu: readonly string[] = []) => CAI_DAT.settings(thu);

const KY_CHI = kyChi({
  rows: CTV_ROWS,
  commissions: COMMISSIONS,
  entryOf: ENTRY_OF,
  past: PAST,
  countsOf,
  settings: ctvSettings,
  addEntry: (r, kind, at, delta, reason, by) => {
    entry(r, kind, at, "", delta, undefined, reason, by);
  },
});

const DUYET = duyetGia({
  rows: CTV_ROWS,
  attributionOf: (id) => ATTRIBUTIONS.find((a) => a.orderId === id || a.id === id),
  orderOf: orderFacts,
  buyerIsCtv: (id) => BUYERS.get(id)?.phone === "sdt-thu",
  buyerOf,
  attach,
  adjust: addAdjustment,
});

/** Đề nghị có sẵn: gắn đơn, đổi CTV, cộng số dư, CTV vừa bị tạm dừng; của người khác và của chính Quyên. */
function seedRequests() {
  const [mau, thu, long] = [all[MAU], all[THU], all[LONG]];
  const paused = CTV_ROWS.find((r) => r.affiliate.status === "suspended");
  if (SO !== undefined || !mau || !thu || !long || !paused) return;
  const other = { id: OTHER, name: "Thu Hà" };
  const minhAnh = { id: idOf(9_999), name: "Minh Anh" };
  const order = (code: string, buyer: string, at: number, home: string) => {
    const n = ++orderNo;
    const line = { name: ITEMS[3][0], sku: ITEMS[3][1], qty: 1, price: 879_000 };
    const { orderId } = seedCtvOrder(n, code, ago(at), "delivered", [line], buyer);
    BUYERS.set(orderId, { phone: `sdt-${code}`, home });
    return { orderId };
  };
  DUYET.add(
    thu,
    order("DH33000060", "Nguyễn Thị Lan", 2, "nha-lan"),
    "Khách quên nhập mã, CTV gửi ảnh chat",
    other,
    ago(0.3),
  );
  DUYET.add(mau, { amount: 300_000 }, "Thưởng đợt Tết theo bảng chị Quyên gửi", other, ago(1.2));
  const taken = ATTRIBUTIONS.find((a) => a.orderCode === "DH33000013");
  if (taken !== undefined)
    DUYET.add(
      long,
      { orderId: taken.orderId },
      "Khách nhắn là xem video của kênh Sen Mặc Đẹp Mỗi Ngày rồi mới đặt, mã nhập nhầm của bạn khác; ảnh chat đã lưu ở hộp thư của shop",
      minhAnh,
      ago(1.6),
    );
  DUYET.add(
    paused,
    order("DH33000061", "Đỗ Mai Hoa", 6, "nha-hoa"),
    "CTV gọi điện báo khách của mình",
    minhAnh,
    ago(5),
  );
  DUYET.add(thu, order("DH33000062", "Ngô Thị Mơ", 1, "nha-thu"), "Khách nói bạn này giới thiệu", minhAnh, ago(0.1));
}
seedRequests();

/** Việc trên đơn làm shop phải hoàn tiền: đơn đã trả hoa hồng thì chỉ Chủ shop làm được (CTV-9). */
function commissionPaid(method: string, path: string, thu: readonly string[]): Answer | undefined {
  const m = /^\/orders\/([^/]+)(?:\/(returns|cancel|delete|shipments))?$/u.exec(path);
  if (m === null || method === "GET" || nameOf(thu) === OWNER) return undefined;
  const paid = COMMISSIONS.filter((c) => c.orderId === m[1] && c.status === "paid").reduce((n, c) => n + netOf(c), 0);
  return paid > 0 ? fail(409, "affiliate_commission_paid", { paidCommissionAmount: paid }) : undefined;
}

const ACTIONS: Readonly<Record<string, (r: FakeCtvRow, body: Record<string, unknown>, by: string) => Answer>> = {
  "verify-identity": verify,
  approve,
  status: setStatus,
  code: changeCode,
  adjustments: adjust,
  "erase-personal-data": erase,
};

/**
 * Dựng sẵn bước mà CRM không làm được trong bản giả (plan việc 8): POST /api/v1/gia/ctv {"viec": …}
 *   dang-ky {fullName, phone}: đăng ký trên website, đã chấp nhận điều khoản
 *   don {ctv: mã CTV, code, daysAgo, lines: [{eligible, qty, item}], reason?: self_purchase | same_address}: đơn web
 *   giao {code, daysAgo} · duyet {code}: hết 14 ngày · hoan {code, line, returned}: khách trả tổng cộng mấy chiếc
 */
function stage(body: Record<string, unknown>): Answer {
  if (body.viec === "dang-ky") {
    const made = create(body);
    const row = CTV_ROWS[0];
    if (made.status !== 201 || row === undefined) return made;
    row.affiliate = { ...row.affiliate, appliedVia: "web", termsAccepted: true };
    return { status: 201, body: row.affiliate };
  }
  const code = text(body.code);
  const daysAgo = Number(body.daysAgo);
  if (body.viec === "don") {
    const row = CTV_ROWS.find((r) => r.affiliate.code === body.ctv);
    if (row === undefined) return fail(404, "not_found");
    const reason = text(body.reason);
    addOrder(row, {
      code,
      placed: daysAgo,
      source: "code",
      lines: body.lines as LineSpec[],
      ...(reason === "" ? {} : { reason, review: reason === "self_purchase" ? "rejected" : "held" }),
    });
    row.ordersRecent += daysAgo <= 30 ? 1 : 0;
    return { status: 201, body: ATTRIBUTIONS.find((a) => a.orderCode === code) };
  }
  const mine = COMMISSIONS.filter((c) => c.orderCode === code);
  const row = CTV_ROWS.find((r) => r.affiliate.id === mine[0]?.affiliateId);
  if (row === undefined) return fail(404, "not_found");
  if (body.viec === "giao") {
    for (const c of mine) deliver(row, c, daysAgo);
    for (const a of ATTRIBUTIONS.filter((x) => x.orderCode === code)) {
      a.orderStatus = "delivered";
      deliverCtvOrder(a.orderId);
    }
  } else if (body.viec === "duyet") for (const c of mine) approveLine(row, c);
  else if (body.viec === "hoan") {
    const c = mine[Number(body.line)];
    if (c !== undefined) takeBack(row, c, Number(body.returned), new Date().toISOString(), "Khách trả hàng");
  } else return fail(422, "invalid_input");
  row.ledger.sort((x, y) => x.createdAt.localeCompare(y.createdAt));
  return { status: 200, body: mine };
}

/** Câu trả lời đã ghi của từng khóa chống trùng: gửi lại cùng khóa thì không làm lần nữa. Lời từ chối không lưu. */
const SEEN = new Map<string, Answer>();

function once(idem: string | undefined, work: () => Answer): Answer {
  const key = idem ?? "";
  const seen = SEEN.get(key);
  if (seen !== undefined) return seen;
  const answer = work();
  if (key !== "" && answer.status < 300) SEEN.set(key, answer);
  return answer;
}

/** Báo cáo CTV: đơn cộng từ ghi nhận và hoa hồng; lượt bấm bịa theo số thứ tự CTV và ngày, có người 0 lượt bấm. */
function report(q: URLSearchParams, thu: readonly string[]): Answer {
  if (thu.includes("cham")) return { status: 200, body: null, hang: true };
  if (thu.includes("cam")) return fail(403, "forbidden");
  if (thu.includes("loi")) return fail(500, "internal");
  const from = Date.parse(q.get("from") ?? "");
  const to = Date.parse(q.get("to") ?? "");
  if (!(to > from) || to - from > 366 * DAY) return fail(422, "invalid_input");
  if (thu.includes("rong")) return { status: 200, body: { byAffiliate: [], byDay: [] } };
  const vnDay = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);
  const days = new Map<string, { day: string; clicks: number; orders: number; commission: number }>();
  const onDay = (day: string) => {
    const d = days.get(day) ?? { day, clicks: 0, orders: 0, commission: 0 };
    days.set(day, d);
    return d;
  };
  const now = Date.now();
  const byAffiliate = CTV_ROWS.flatMap((r, i): AffiliateReportRow[] => {
    const a = r.affiliate;
    if (a.code === undefined) return [];
    let clicks = 0;
    for (let t = from, k = 0; t < Math.min(to, now); t += DAY, k++) {
      const n = i % 5 === 0 ? 0 : (i * 7 + k * 3) % 11;
      clicks += n;
      if (n > 0) onDay(vnDay(t)).clicks += n;
    }
    const mine = ATTRIBUTIONS.filter((x) => {
      const t = Date.parse(x.attributedAt);
      return x.affiliateId === a.id && x.reviewStatus !== "rejected" && t >= from && t < to;
    });
    const own = COMMISSIONS.filter((c) => c.affiliateId === a.id && mine.some((x) => x.orderId === c.orderId));
    const sum = (s: Commission["status"]) => own.filter((c) => c.status === s).reduce((n, c) => n + netOf(c), 0);
    for (const x of mine) onDay(vnDay(Date.parse(x.attributedAt))).orders += 1;
    if (clicks === 0 && mine.length === 0) return [];
    const [estimated, pending, approved, paid] = [sum("estimated"), sum("pending"), sum("approved"), sum("paid")];
    const delivered = mine.filter((x) => x.orderStatus === "delivered").length;
    return [
      {
        affiliateId: a.id,
        code: a.code,
        fullName: a.fullName,
        tier: a.tier,
        clicks,
        orders: mine.length,
        returningOrders: Math.floor(mine.length / 3),
        cancelledOrders: mine.filter((x) => ["cancelled", "returned"].includes(x.orderStatus)).length,
        deliveredAmount: own
          .filter((c) => ["pending", "approved", "paid"].includes(c.status))
          .reduce((n, c) => n + c.eligibleAmount, 0),
        estimated,
        pending,
        approved,
        paid,
        deliveredOrders: delivered,
        keptOrders: delivered,
        commission: estimated + pending + approved + paid,
      },
    ];
  });
  const byDay = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  return { status: 200, body: { byAffiliate, byDay } };
}

export function ctvGia(
  method: string,
  url: URL,
  body: Record<string, unknown>,
  idem?: string,
  referer?: string,
): Answer | undefined {
  // ?thu=bo-affiliate.manage trên màn (xem fakeTongQuan): máy chủ thật không đưa SĐT, email cho người này.
  const off = referer === undefined ? [] : (new URL(referer).searchParams.get("thu") ?? "").split(",");
  const can = (permission: string) => !off.includes(`bo-${permission}`);
  const manage = can("affiliate.manage");
  const path = url.pathname.replace(/^\/api\/v1/u, "");
  if (path === "/gia/ctv") return stage(body);
  const paid = commissionPaid(method, path, off);
  if (paid !== undefined) return paid;
  const asked = DUYET.handle(method, path, url.searchParams, body, off, (work) => once(idem, work));
  if (asked !== undefined) return asked;
  const cd = CAI_DAT.handle(method, path, url.searchParams, body, off, (work) => once(idem, work));
  if (cd !== undefined) return cd;
  const own = money(method, path, new URLSearchParams(url.searchParams), body, off, idem);
  if (own !== undefined) return own;
  const run = KY_CHI.handle(method, path, body, off, (work) => once(idem, work));
  if (run !== undefined) return run;
  if (path === "/affiliate-reports/summary" && method === "GET") return report(url.searchParams, off);
  if (path === "/affiliates") {
    if (method === "GET") return list(url.searchParams);
    return method === "POST" ? once(idem, () => create(body)) : undefined;
  }
  const m = /^\/affiliates\/([^/]+)(?:\/([a-z-]+(?:\/[a-z]+)?))?$/u.exec(path);
  if (m === null) return undefined;
  const [, id, sub] = m;
  const row = CTV_ROWS.find((r) => r.affiliate.id === id);
  if (row === undefined) return fail(404, "not_found");
  if (method === "GET" && sub === undefined) {
    const out = detail(row);
    if (!manage) {
      out.affiliate = { ...out.affiliate };
      delete out.affiliate.phone;
      delete out.affiliate.email;
    }
    return { status: 200, body: out };
  }
  if (method === "PATCH" && sub === undefined)
    return manage ? once(idem, () => update(row, body)) : fail(403, "forbidden");
  if (method === "GET" && sub === "ledger") return ledger(row, url.searchParams);
  if (sub?.startsWith("payout-profile") === true) {
    const call = `${method} ${sub}`;
    if (call === "PUT payout-profile")
      return manage ? once(idem, () => putProfile(row, body, nameOf(off))) : fail(403, "forbidden");
    if (call === "POST payout-profile/verify")
      return can("affiliate.payout.approve")
        ? once(idem, () => verifyProfile(row, body, nameOf(off)))
        : fail(403, "forbidden");
    if (call === "POST payout-profile/reveal")
      return can("affiliate.payout_profile.read") ? reveal(row, idem) : fail(403, "forbidden");
    return undefined;
  }
  const act = sub === undefined ? undefined : ACTIONS[sub];
  return method === "POST" && act !== undefined ? once(idem, () => act(row, body, nameOf(off))) : undefined;
}
