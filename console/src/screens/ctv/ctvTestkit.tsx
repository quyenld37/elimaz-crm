// API giả (fetch) và hàng mẫu cho test của bộ màn CTV. Chỉ test nhập tệp này. Trả đúng kiểu của client sinh.
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import type {
  Affiliate,
  AffiliateDetail,
  AffiliateList,
  AffiliateListItem,
  AffiliateReport,
  AffiliateSettings,
  AffiliateTerms,
  Attribution,
  Commission,
  CommissionRule,
  Grant,
  Payout,
  PayoutRun,
  ReconcileRunList,
} from "../../api";
import {
  NOT_FOUND,
  emptyWrites,
  meReply,
  renderScreens,
  reply,
  stubApi,
  type WriteQueue,
} from "../../app/screenTestkit";
import { screens } from "./route";

/** Dựng hàng mẫu: giá trị gốc, ô nào truyền vào thì ghi đè. */
const make =
  <T extends object>(base: T) =>
  (p: Partial<T> = {}): T => ({ ...base, ...p });

export const ID1 = "0195f3b2-0000-7000-8000-00000000a001";
export const ID2 = "0195f3b2-0000-7000-8000-00000000a002";
export const RUN1 = "0195f3b2-0000-7000-8000-00000000b001";

export const affiliate = make<Affiliate>({
  id: ID1,
  code: "LAN01",
  fullName: "Nguyễn Thị Lan",
  phone: "+84912345678",
  tier: "ctv",
  status: "active",
  statusReason: "",
  appliedVia: "web",
  identityVerified: true,
  termsAccepted: true,
  createdAt: "2026-12-01T03:00:00Z",
  version: 4,
});

export const listItem = make<AffiliateListItem>({
  ...affiliate(),
  hasProfile: true,
  profileVerified: true,
  pending: 120_000,
  approved: 690_000,
  ordersRecent: 9,
  deliveredRecent: 4_860_000,
});

export const detail = make<AffiliateDetail>({
  affiliate: affiliate(),
  balances: { estimated: 50_000, pending: 120_000, approved: 690_000, paid: 300_000, taxWithheld: 0 },
  profile: {
    exists: true,
    verified: true,
    holderMatches: true,
    taxCommitment: false,
    idLast4: "4321",
    taxCodeLast4: "",
    bankLast4: "9876",
    bankBin: "970436",
    bankName: "Vietcombank",
    accountHolder: "NGUYEN THI LAN",
    version: 2,
  },
  links: [
    { id: "l1", landingPath: "/?ref=LAN01", label: "Trang chủ", clicks30d: 42, createdAt: "2026-12-02T03:00:00Z" },
  ],
});

export const FULL = { idNumber: "079123456789", taxCode: "", bankAccount: "0123456789012" };

export const settings = make<AffiliateSettings>({
  mode: "off",
  model: "last_click",
  windowDays: 30,
  codeBeatsLink: true,
  proxyOrders: false,
  approveWaitDays: 7,
  requireCodSettled: true,
  payoutThreshold: 200_000,
  twoPersonPayout: true,
  twoPersonRules: true,
  pilotMaxActive: 10,
  openTiers: ["ctv"],
  burstThreshold: 5,
  tax: { rateBp: 1000, threshold: 2_000_000 },
  version: 3,
});

export const rule = make<CommissionRule>({
  id: "r1",
  ruleKey: "k1",
  ruleVersion: 1,
  name: "Mặc định 7%",
  scope: "default",
  affiliateCode: "",
  productName: "",
  rateBp: 700,
  validFrom: "2026-12-01T00:00:00Z",
  status: "approved",
  createdAt: "2026-12-01T00:00:00Z",
});

export const run = make<PayoutRun>({
  id: RUN1,
  period: "2026-11",
  kind: "real",
  status: "approved",
  threshold: 200_000,
  tax: { rateBp: 1000, threshold: 2_000_000 },
  preparedAt: "2026-12-02T03:00:00Z",
  payable: 2,
  netTotal: 900_000,
  paidCount: 0,
  version: 5,
});

export const payout = make<Payout>({
  id: "p1",
  runId: RUN1,
  affiliateId: ID1,
  affiliateCode: "LAN01",
  affiliateName: "Nguyễn Thị Lan",
  trial: false,
  gross: 500_000,
  taxWithheld: 0,
  net: 500_000,
  status: "approved",
  blockedReasons: [],
  blockedLabels: [],
  carryReason: "",
  failedReason: "",
  version: 1,
});

export const held = make<Attribution>({
  id: "a1",
  orderId: "o1",
  orderCode: "DH0001",
  orderStatus: "new",
  affiliateId: ID1,
  affiliateCode: "LAN01",
  affiliateName: "Nguyễn Thị Lan",
  sourceType: "link",
  model: "last_click",
  windowDays: 30,
  reviewStatus: "held",
  reviewReason: "burst",
  attributedAt: "2026-12-05T03:00:00Z",
  grandTotal: 800_000,
  commission: 0,
  version: 1,
});

export const commission = make<Commission>({
  id: "c1",
  orderId: "o1",
  orderCode: "DH0001",
  orderItemId: "i1",
  affiliateId: ID1,
  affiliateCode: "LAN01",
  affiliateName: "Nguyễn Thị Lan",
  sku: "AO01",
  productName: "Áo thun",
  quantity: 2,
  eligibleAmount: 400_000,
  rateBp: 700,
  amount: 28_000,
  reversedAmount: 0,
  returnedQty: 0,
  status: "pending",
  cancelReason: "",
  reviewStatus: "ok",
  createdAt: "2026-12-05T03:00:00Z",
});

export const grantsOf = (...perms: string[]): Grant[] =>
  ["affiliate.read", ...perms].map((permission) => ({ permission, scope: { type: "all", id: "" } }));

export interface Fake extends WriteQueue {
  grants: Grant[];
  items: AffiliateListItem[];
  counts: Record<string, number>;
  detail: AffiliateDetail;
  rules: CommissionRule[];
  settings: AffiliateSettings;
  terms: AffiliateTerms[];
  runs: PayoutRun[];
  payouts: Payout[];
  held: Attribution[];
  commissions: Commission[];
  reconcile: ReconcileRunList;
  report: AffiliateReport;
  listQueries: URLSearchParams[];
}

function read(f: Fake, p: string, q: URLSearchParams): Response {
  if (p === "/api/v1/me") return meReply(f.grants);
  if (p === "/api/v1/affiliates") {
    f.listQueries.push(q);
    return reply({ items: f.items, counts: f.counts } satisfies AffiliateList);
  }
  if (p === `/api/v1/affiliates/${f.detail.affiliate.id}`) return reply(f.detail);
  if (/^\/api\/v1\/affiliates\/[^/]+\/ledger$/.test(p)) return reply({ items: [], balances: f.detail.balances });
  if (p === "/api/v1/affiliate-commission-rules") return reply({ items: f.rules });
  if (p === "/api/v1/affiliate-settings") return reply(f.settings);
  if (p === "/api/v1/affiliate-terms") {
    const cur = f.terms.find((t) => t.published);
    return reply({ items: f.terms, ...(cur === undefined ? {} : { currentId: cur.id }) });
  }
  if (p === "/api/v1/affiliate-payout-runs") return reply({ items: f.runs });
  const one = /^\/api\/v1\/affiliate-payout-runs\/([^/]+)$/.exec(p);
  if (one !== null) {
    const r = f.runs.find((x) => x.id === one[1]);
    return r === undefined ? reply(NOT_FOUND, 404) : reply({ run: r, payouts: f.payouts });
  }
  if (p === "/api/v1/affiliate-attributions") return reply({ items: q.get("reviewStatus") === "held" ? f.held : [] });
  if (p === "/api/v1/affiliate-commissions")
    return reply({ items: q.get("missingRule") === "true" ? [] : f.commissions });
  if (p === "/api/v1/affiliate-reconcile-runs") return reply(f.reconcile);
  if (p === "/api/v1/affiliate-reports/summary") return reply(f.report);
  return reply(NOT_FOUND, 404);
}

function write(f: Fake, p: string): Response {
  if (p.endsWith("/payout-profile/reveal")) return reply({ ...f.detail.profile, ...FULL });
  return reply(f.detail.affiliate);
}

export function installFake(): Fake {
  const f: Fake = {
    grants: grantsOf("affiliate.manage"),
    items: [],
    counts: { pending: 0, active: 0, suspended: 0, closed: 0, rejected: 0 },
    detail: detail(),
    rules: [],
    settings: settings(),
    terms: [],
    runs: [],
    payouts: [],
    held: [],
    commissions: [],
    reconcile: { items: [], payoutsLocked: false },
    report: { byAffiliate: [], byDay: [] },
    listQueries: [],
    ...emptyWrites(),
  };
  return stubApi(f, read, write);
}

export const renderAt = (path: string) => renderScreens(screens, path);

/** Bắt đầu mỗi test với API giả mới (trao cho onFake) và dọn sau test. */
export function setupCtv(onFake: (f: Fake) => void) {
  beforeEach(() => {
    onFake(installFake());
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
}
