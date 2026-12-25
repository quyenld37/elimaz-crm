// CTV giả cho hồ sơ "thuong" của dev:gia (các màn /ctv): 60 CTV đủ năm trạng thái (30 đang hoạt động) và 2 hồ sơ đã
// xóa. Họ tên, SĐT bịa. Mọi số tiền cộng ra từ sổ (`ledger`) và đơn của từng người, nên các màn khớp nhau.
// CRM_CTV_SO=0 hay 1: chỉ lấy chừng ấy CTV, để xem danh sách trống và một dòng.
import type {
  Affiliate,
  AffiliateBalances,
  AffiliateListItem,
  AffiliateSettings,
  AffiliateStatus,
  AffiliateTier,
  LedgerEntry,
} from "../src/api/index.ts";

const DAY = 86_400_000;
/** Chờ sau giao mới được duyệt, ngưỡng chi, mức bắt đầu khấu trừ thuế: như cài đặt mặc định. */
const WAIT = 14;
const THRESHOLD = 200_000;
const TAX_FROM = 5_000_000;
const PILOT_MAX = 30;

const FAMILY = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Ngô", "Dương", "Lý"];
const MIDDLE = ["Thị", "Thu", "Ngọc", "Minh", "Phương", "Khánh"];
const GIVEN = ["Hạnh", "Vân", "Trang", "Yến", "Nhung", "Loan", "Thảo", "Quỳnh", "Tâm", "Huệ", "Ly", "Sen", "Xuân"];

const pick = (list: readonly string[], n: number) => list[n % list.length] ?? "";
const hex = (n: number, len: number) => n.toString(16).padStart(len, "0");
const idOf = (n: number) => `0195f3b2-0030-7000-8000-${hex(n, 12)}`;

export interface FakeCtvRow {
  affiliate: Affiliate;
  hasProfile: boolean;
  profileVerified: boolean;
  /** Hoa hồng của đơn chưa giao xong (chưa vào sổ). */
  estimated: number;
  /** Cũ trước, mới sau. */
  ledger: LedgerEntry[];
  ordersRecent: number;
  deliveredRecent: number;
}

/** Số dư bằng tổng các dòng sổ. */
export function balancesOf(r: FakeCtvRow): AffiliateBalances {
  const sum = (k: "pending" | "approved" | "paid" | "taxWithheld") => r.ledger.reduce((n, e) => n + e[k], 0);
  return {
    estimated: r.estimated,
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

const codes = new Map<string, number>();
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
  const n = (codes.get(prefix) ?? 0) + 1;
  codes.set(prefix, n);
  return `${prefix}${String(n).padStart(3, "0")}`;
}

function history(i: number, joinedDays: number) {
  const now = Date.now();
  const ledger: LedgerEntry[] = [];
  const add = (
    kind: LedgerEntry["kind"],
    daysAgo: number,
    orderCode: string,
    delta: Partial<Pick<LedgerEntry, "pending" | "approved" | "paid" | "taxWithheld">>,
    reason = "",
  ) => {
    ledger.push({
      id: `${idOf(i)}-${String(ledger.length)}`,
      kind,
      reason,
      actorType: kind === "payout" ? "staff" : "system",
      ...(kind === "payout" ? { actorName: "Thu Hà" } : {}),
      createdAt: new Date(now - daysAgo * DAY).toISOString(),
      orderCode,
      pending: 0,
      approved: 0,
      paid: 0,
      taxWithheld: 0,
      ...delta,
    });
  };

  // Đơn đã giao, cũ trước. Người số dư âm chỉ có đơn cũ, đã trả hết rồi bị thu lại.
  const count = i === NEGATIVE ? 4 : i === TAXED ? 9 : i % 6;
  const orders = Array.from({ length: count }, (_, k) => ({
    code: `DH${String(30_000_000 + i * 100 + k)}`,
    daysAgo: Math.min(joinedDays - 1, (count - 1 - k) * 8 + 3 + (i % 5) + (i === NEGATIVE ? 45 : 0)),
    eligible: (150_000 + ((i * 37 + k * 53) % 20) * 35_000) * (i === TAXED ? 20 : 1),
  }));
  let ready = 0;
  for (const o of orders) {
    const fee = Math.round(o.eligible / 10);
    add("accrual", o.daysAgo, o.code, { pending: fee });
    if (o.daysAgo <= WAIT) continue;
    add("approve", o.daysAgo - WAIT, o.code, { pending: -fee, approved: fee });
    // Đã duyệt từ kỳ trước thì đã nằm trong một lần chi.
    if (o.daysAgo > WAIT + 20) ready += fee;
  }
  if (ready >= THRESHOLD) {
    const tax = ready >= TAX_FROM ? Math.round(ready / 10) : 0;
    add("payout", 18, "", { approved: -ready, paid: ready - tax, taxWithheld: tax });
  }
  const first = orders[0];
  if (i === NEGATIVE && first !== undefined) {
    add("clawback", 2, first.code, { approved: -Math.round(first.eligible / 10) }, "Khách trả hàng sau khi đã chi");
  }
  ledger.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const recent = orders.filter((o) => o.daysAgo <= 30);
  return {
    ledger,
    ordersRecent: recent.length,
    deliveredRecent: recent.reduce((n, o) => n + o.eligible, 0),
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
  const h = approved ? history(i, joinedDays) : { ledger: [], ordersRecent: 0, deliveredRecent: 0 };
  // Đơn chưa giao: chỉ người đang hoạt động, một số người.
  const waiting = status === "active" && i !== NEGATIVE && i % 4 === 1 ? 1 : 0;
  return {
    affiliate: {
      id: idOf(erased ? 900 + i : i),
      ...(approved ? { code: codeOf(name), approvedAt: at(joinedDays - 1) } : {}),
      fullName: name,
      ...(erased
        ? { erasedAt: at(5) }
        : {
            phone: `+849${String(10_000_000 + ((i * 7_654_321) % 89_999_999))}`,
            ...(i % 4 === 0 ? {} : { email: `ctv${String(i)}@vidu.test` }),
            channels: `https://tiktok.com/@kenh-thu-${String(i)}`,
          }),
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
    hasProfile: approved && i % 7 !== 3,
    profileVerified: approved && i % 7 !== 3 && i % 5 !== 2,
    estimated: waiting * 45_000,
    ...h,
    ordersRecent: h.ordersRecent + waiting,
  };
}

const SO = process.env.CRM_CTV_SO;
const all = STATUSES.map((s, i) => build(i, s));
/** Mới đăng ký trước. */
export const CTV_ROWS: FakeCtvRow[] = (
  SO === "0" || SO === "1" ? all.slice(0, Number(SO)) : [...all, build(20, "closed", true), build(41, "rejected", true)]
).sort((a, b) => b.affiliate.createdAt.localeCompare(a.affiliate.createdAt));

const listItem = (r: FakeCtvRow): AffiliateListItem => {
  const b = balancesOf(r);
  return {
    ...r.affiliate,
    hasProfile: r.hasProfile,
    profileVerified: r.profileVerified,
    pending: b.pending,
    approved: b.approved,
    ordersRecent: r.ordersRecent,
    deliveredRecent: r.deliveredRecent,
  };
};

export const ctvSettings = (): AffiliateSettings => ({
  mode: "pilot",
  model: "last_click",
  windowDays: 7,
  codeBeatsLink: true,
  proxyOrders: false,
  approveWaitDays: WAIT,
  requireCodSettled: false,
  payoutThreshold: THRESHOLD,
  twoPersonPayout: true,
  twoPersonRules: false,
  pilotMaxActive: PILOT_MAX,
  openTiers: ["ctv", "koc", "strategic"],
  burstThreshold: 3,
  tax: { rateBp: 1000, threshold: TAX_FROM },
  activeCount: CTV_ROWS.filter((r) => r.affiliate.status === "active").length,
  version: 1,
});

interface Answer {
  status: number;
  body: unknown;
}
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

const normPhone = (raw: unknown): string | null => {
  const m = /^(?:\+84|84|0)([1-9]\d{8,9})$/u.exec(String(raw).replace(/[\s.-]/gu, ""));
  return m?.[1] === undefined ? null : `+84${m[1]}`;
};

function create(body: Record<string, unknown>): Answer {
  const phone = normPhone(body.phone);
  if (phone === null) return fail(422, "invalid_phone");
  const owner = CTV_ROWS.find((r) => r.affiliate.phone === phone);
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
    hasProfile: false,
    profileVerified: false,
    estimated: 0,
    ledger: [],
    ordersRecent: 0,
    deliveredRecent: 0,
  });
  return { status: 201, body: affiliate };
}

/** Câu trả lời đã ghi của từng khóa chống trùng: gửi lại cùng khóa thì không làm lần nữa. */
const SEEN = new Map<string, Answer>();

export function ctvGia(method: string, url: URL, body: Record<string, unknown>, idem?: string): Answer | undefined {
  const path = url.pathname.replace(/^\/api\/v1/u, "");
  if (method === "GET" && path === "/affiliate-settings") return { status: 200, body: ctvSettings() };
  if (path !== "/affiliates") return undefined;
  if (method === "GET") return list(url.searchParams);
  if (method !== "POST") return undefined;
  const key = idem ?? "";
  const answer = SEEN.get(key) ?? create(body);
  if (key !== "") SEEN.set(key, answer);
  return answer;
}
