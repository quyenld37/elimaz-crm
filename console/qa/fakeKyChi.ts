// Kỳ chi CTV giả (plan docs/plan/ctv.md việc 5): dựng khoản từ sổ của fakeCtv, cùng luật, thứ tự kiểm và mã lỗi với
// internal/modules/affiliate/payouts.go. Số tài khoản trong tệp xuất là số bịa bắt đầu bằng 000.
import type {
  AffiliateSettings,
  Commission,
  CommissionPayoutRef,
  LedgerEntry,
  Payout,
  PayoutRun,
  PayoutRunDetail,
} from "../src/api/index.ts";
import type { Answer, FakeCtvRow } from "./fakeCtv.ts";

/** Người đang dùng dev:gia (userId của /api/v1/me trong fakeApi) và người lập các kỳ có sẵn. */
export const ME = "0195f3b2-0000-7000-8000-000000000001";
export const OTHER = "0195f3b2-0000-7000-8000-000000000002";
const NAME: Readonly<Record<string, string>> = { [ME]: "Quyên", [OTHER]: "Thu Hà" };

type Item = Pick<LedgerEntry, "id"> & { amount: number };
/** Thiếu bốn số soát thì tính từ dòng sổ đang giữ lúc trả lời. */
interface FakePayout extends Omit<Payout, keyof ReviewCounts>, Partial<ReviewCounts> {
  /** Dòng sổ đang giữ; ghi lỗi thì nhả hết. */
  items: Item[];
}
type RunBase = Omit<
  PayoutRun,
  | "payable"
  | "grossTotal"
  | "taxTotal"
  | "netTotal"
  | "paidCount"
  | "blockedCount"
  | "preparedByName"
  | "approvedByName"
>;
interface FakeRun {
  run: RunBase;
  payouts: FakePayout[];
}

export type ReviewCounts = Pick<Payout, "orderCount" | "recipientCount" | "staffAssignedCount" | "releasedCount">;

/** Lần trả đã qua của một CTV, có sẵn trong sổ lúc dựng dữ liệu. */
export interface PastPayout {
  row: FakeCtvRow;
  gross: number;
  tax: number;
  paidAt: string;
  items: Item[];
}

interface Deps {
  /** Bốn số soát của các hoa hồng trong một khoản (việc 11). */
  countsOf: (commissionIds: ReadonlySet<string>) => ReviewCounts;
  rows: readonly FakeCtvRow[];
  commissions: readonly Commission[];
  /** Bút toán thuộc hoa hồng nào. */
  entryOf: ReadonlyMap<string, string>;
  past: readonly PastPayout[];
  settings: (thu: readonly string[]) => AffiliateSettings;
  addEntry: (
    r: FakeCtvRow,
    kind: LedgerEntry["kind"],
    at: string,
    delta: Partial<LedgerEntry>,
    reason?: string,
    by?: string,
  ) => void;
}

const fail = (status: number, error: string): Answer => ({ status, body: { error, request_id: "gia-1" } });
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const chars = (s: string) => Array.from(s).length;
const uid = (n: number) => `0195f3b2-0031-7000-8000-${n.toString(16).padStart(12, "0")}`;

/** Tháng thứ `back` trước tháng này theo giờ Việt Nam; 1: tháng vừa hết. */
function monthsAgo(back: number): string {
  const vn = new Date(Date.now() + 7 * 3_600_000);
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
}
/** 0 giờ ngày đầu tháng sau của kỳ, giờ Việt Nam. */
function cutoffOf(period: string): string {
  const [y = 0, m = 1] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1) - 7 * 3_600_000).toISOString();
}

const ORDER = ["draft", "approved", "failed", "blocked", "paid", "carried"];
const PAYABLE = ["draft", "approved", "paid"];
const LABEL: Readonly<Record<string, string>> = {
  identity_unverified: "Chưa xác thực danh tính",
  payout_profile_missing: "Chưa có hồ sơ nhận tiền",
  payout_profile_unverified: "Hồ sơ nhận tiền chưa duyệt",
  terms_not_accepted: "Chưa chấp nhận điều khoản hiện hành",
  affiliate_suspended: "CTV đang tạm dừng",
  tax_policy_unconfirmed: "Chính sách thuế chưa xác nhận",
};

export function kyChi(deps: Deps) {
  const runs: FakeRun[] = [];
  let seq = 0;

  const rowOf = (affiliateId: string) => deps.rows.find((r) => r.affiliate.id === affiliateId);
  const held = () =>
    new Set(
      runs
        .filter((r) => r.run.kind === "real")
        .flatMap((r) => r.payouts)
        .flatMap((p) => p.items.map((i) => i.id)),
    );

  /** Writer.build: gom dòng sổ "được duyệt" chưa thuộc khoản thật nào. */
  function build(run: RunBase): FakePayout[] {
    const used = held();
    const cutoff = cutoffOf(run.period);
    const out: FakePayout[] = [];
    for (const r of deps.rows) {
      const open = r.ledger.filter((e) => e.approved !== 0 && e.kind !== "payout" && !used.has(e.id));
      if (open.length === 0) continue;
      const items = open
        .filter((e) => e.approved < 0 || e.createdAt < cutoff)
        .map((e) => ({ id: e.id, amount: e.approved }));
      const gross = items.reduce((n, i) => n + i.amount, 0);
      const a = r.affiliate;
      const blocked = [
        ...(a.identityVerified ? [] : ["identity_unverified"]),
        ...(r.profile === null ? ["payout_profile_missing"] : r.profile.verified ? [] : ["payout_profile_unverified"]),
        ...(a.termsAccepted ? [] : ["terms_not_accepted"]),
        ...(a.status === "active" ? [] : ["affiliate_suspended"]),
        ...(run.kind === "real" && run.tax.confirmedAt === undefined ? ["tax_policy_unconfirmed"] : []),
      ];
      const carry =
        gross < 0 ? "negative_balance" : gross === 0 ? "zero" : gross < run.threshold ? "below_threshold" : "";
      const status = carry !== "" ? "carried" : blocked.length > 0 ? "blocked" : "draft";
      const tax =
        status !== "draft" || r.profile?.taxCommitment === true || gross < run.tax.threshold
          ? 0
          : Math.floor((gross * run.tax.rateBp) / 10_000);
      out.push({
        id: uid(1_000 + ++seq),
        runId: run.id,
        affiliateId: a.id,
        affiliateCode: a.code ?? "",
        affiliateName: a.fullName,
        trial: run.kind === "trial",
        gross,
        taxWithheld: tax,
        net: gross - tax,
        status,
        blockedReasons: status === "blocked" ? blocked : [],
        blockedLabels: status === "blocked" ? blocked.map((b) => LABEL[b] ?? "") : [],
        carryReason: carry,
        failedReason: "",
        version: 1,
        items: status === "draft" ? items : [],
      });
    }
    return out;
  }

  const newRun = (period: string, kind: PayoutRun["kind"], by: string, s: AffiliateSettings, at: string): RunBase => ({
    id: uid(++seq),
    period,
    kind,
    status: "draft",
    threshold: s.payoutThreshold,
    tax: { ...s.tax },
    preparedBy: by,
    preparedAt: at,
    version: 1,
  });

  const totals = (ps: readonly FakePayout[]) => {
    // Ba tổng cùng một tập khoản, như SumPayouts của máy chủ.
    const pay = ps.filter((p) => PAYABLE.includes(p.status));
    const sum = (of: (p: FakePayout) => number) => pay.reduce((n, p) => n + of(p), 0);
    return {
      payable: pay.length,
      grossTotal: sum((p) => p.gross),
      taxTotal: sum((p) => p.taxWithheld),
      netTotal: sum((p) => p.net),
      paidCount: ps.filter((p) => p.status === "paid").length,
    };
  };
  function payoutView(p: FakePayout, bank = true): Payout {
    const ids = new Set(p.items.flatMap((i) => deps.entryOf.get(i.id) ?? []));
    // Khoản dựng cho đủ số dòng (sized) có sẵn bốn số.
    const out: Payout & { items?: Item[] } = { ...deps.countsOf(ids), ...p };
    delete out.items;
    const f = rowOf(p.affiliateId)?.profile;
    return bank && f !== undefined && f !== null
      ? { ...out, bankName: f.bankName, accountLast4: f.bankLast4, accountHolder: f.accountHolder }
      : out;
  }
  const detail = (r: FakeRun): PayoutRunDetail => ({
    run: { ...r.run, ...totals(r.payouts) },
    payouts: [...r.payouts]
      .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.gross - a.gross)
      .map((p) => payoutView(p)),
  });
  const listItem = (r: FakeRun): PayoutRun => ({
    ...r.run,
    ...totals(r.payouts),
    blockedCount: r.payouts.filter((p) => p.status === "blocked").length,
    ...(r.run.preparedBy === undefined ? {} : { preparedByName: NAME[r.run.preparedBy] ?? "" }),
    ...(r.run.approvedBy === undefined ? {} : { approvedByName: NAME[r.run.approvedBy] ?? "" }),
  });

  // Có sẵn: một kỳ thử đã đóng, một kỳ thật đã hủy còn khoản chuyển lỗi, kỳ thật tháng kia đã trả xong, kỳ thật tháng
  // trước do người khác lập, chờ duyệt.
  const s0 = deps.settings([]);
  if (deps.rows.length > 1) {
    const at = (period: string, day: number) =>
      new Date(Date.parse(cutoffOf(period)) + day * 86_400_000 + 3 * 3_600_000).toISOString();
    const old = monthsAgo(3);
    const trial = newRun(old, "trial", OTHER, s0, at(old, 2));
    runs.push({
      run: {
        ...trial,
        status: "closed",
        note: "Khớp bảng tính tay của kế toán, lệch 0đ",
        closedAt: at(old, 4),
        version: 2,
      },
      payouts: build({ ...trial, period: monthsAgo(1) }).slice(0, 12),
    });
    const past = monthsAgo(2);
    const real = newRun(past, "real", OTHER, s0, at(past, 2));
    const paidRun: FakeRun = { run: real, payouts: [] };
    paidRun.payouts = deps.past.map((p, i) => ({
      id: uid(1_000 + ++seq),
      runId: real.id,
      affiliateId: p.row.affiliate.id,
      affiliateCode: p.row.affiliate.code ?? "",
      affiliateName: p.row.affiliate.fullName,
      trial: false,
      gross: p.gross,
      taxWithheld: p.tax,
      net: p.gross - p.tax,
      status: "paid",
      blockedReasons: [],
      blockedLabels: [],
      carryReason: "",
      failedReason: "",
      bankReference: `FT000${String(100 + i)}4821`,
      paidAt: p.paidAt,
      version: 3,
      items: p.items,
    }));
    const lastPaid = deps.past[0]?.paidAt ?? at(past, 5);
    paidRun.run = {
      ...real,
      status: "closed",
      approvedBy: ME,
      approvedAt: at(past, 3),
      closedAt: lastPaid,
      version: 4,
    };
    const dropped = newRun(past, "real", OTHER, s0, at(past, 1));
    const failed = build({ ...dropped, period: monthsAgo(1) }).find((p) => p.status === "draft");
    runs.push({
      run: {
        ...dropped,
        status: "cancelled",
        approvedBy: ME,
        approvedAt: at(past, 1),
        closedAt: at(past, 1),
        version: 3,
      },
      payouts:
        failed === undefined
          ? []
          : [{ ...failed, status: "failed", failedReason: "Ngân hàng báo sai số tài khoản", version: 3, items: [] }],
    });
    runs.push(paidRun);
    const last = monthsAgo(1);
    const draft: FakeRun = { run: newRun(last, "real", OTHER, s0, at(last, 1)), payouts: [] };
    draft.payouts = build(draft.run);
    runs.push(draft);
  }

  const trialClosed = () => runs.some((r) => r.run.kind === "trial" && r.run.status === "closed");
  const now = () => new Date().toISOString();

  function create(body: Record<string, unknown>, s: AffiliateSettings, me: string): Answer {
    const period = text(body.period);
    const kind = body.kind;
    if (kind !== "trial" && kind !== "real") return fail(422, "invalid_input");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/u.test(period)) return fail(422, "invalid_input");
    if (now() < cutoffOf(period)) return fail(422, "period_not_ended");
    if (s.payoutsLocked === true) return fail(422, "payouts_locked");
    if (kind === "real" && !trialClosed()) return fail(422, "trial_required");
    if (runs.some((r) => r.run.period === period && r.run.kind === kind && r.run.status !== "cancelled"))
      return fail(409, "run_exists");
    const r: FakeRun = { run: newRun(period, kind, me, s, now()), payouts: [] };
    r.payouts = build(r.run);
    runs.push(r);
    return { status: 201, body: detail(r) };
  }

  const saved = (r: FakeRun, patch: Partial<RunBase>): Answer => {
    r.run = { ...r.run, ...patch, version: r.run.version + 1 };
    return { status: 200, body: detail(r) };
  };
  /** requireVerifiedProfiles: khoản thật chờ chuyển mà hồ sơ nhận tiền không còn được duyệt. */
  const unverified = (r: FakeRun) =>
    r.payouts.some(
      (p) =>
        !p.trial &&
        (p.status === "draft" || p.status === "approved") &&
        rowOf(p.affiliateId)?.profile?.verified !== true,
    );
  const profileError = () => fail(409, "profile_unverified");

  function change(
    r: FakeRun,
    act: string,
    body: Record<string, unknown>,
    s: AffiliateSettings,
    me: string,
  ): Answer | undefined {
    const { run } = r;
    if (act === "complete-trial") {
      const note = text(body.note);
      if (chars(note) < 10 || chars(note) > 1000) return fail(422, "invalid_input");
      if (body.version !== run.version) return fail(409, "version_conflict");
      if (run.kind !== "trial" || run.status !== "draft") return fail(422, "invalid_transition");
      return saved(r, { status: "closed", note, closedAt: now() });
    }
    if (body.version !== run.version) return fail(409, "version_conflict");
    switch (act) {
      case "refresh":
        if (run.status !== "draft") return fail(422, "invalid_transition");
        if (s.payoutsLocked === true) return fail(422, "payouts_locked");
        r.payouts = [];
        r.run = { ...run, threshold: s.payoutThreshold, tax: { ...s.tax }, preparedBy: me, preparedAt: now() };
        r.payouts = build(r.run);
        return saved(r, {});
      case "cancel":
        if (run.status === "closed" || run.status === "cancelled") return fail(422, "invalid_transition");
        if (r.payouts.some((p) => p.status === "paid")) return fail(422, "invalid_transition");
        // ClearCancelledRun: khoản chuyển lỗi giữ lại cùng lý do.
        r.payouts = r.payouts.filter((p) => p.status === "failed");
        return saved(r, { status: "cancelled", closedAt: now() });
      case "approve": {
        if (run.status !== "draft" || run.kind !== "real") return fail(422, "invalid_transition");
        if (s.twoPersonPayout && run.preparedBy === me) return fail(403, "self_approval");
        if (run.tax.confirmedAt === undefined) return fail(422, "tax_unconfirmed");
        if (s.payoutsLocked === true) return fail(422, "payouts_locked");
        if (unverified(r)) return profileError();
        const used = held();
        const stale = r.payouts.some(
          (p) =>
            p.status === "draft" &&
            (rowOf(p.affiliateId)?.ledger.some((e) => e.approved < 0 && e.kind !== "payout" && !used.has(e.id)) ===
              true ||
              p.items.reduce((n, i) => n + i.amount, 0) !== p.gross),
        );
        if (stale) return fail(409, "payout_stale");
        r.payouts = r.payouts.map((p) =>
          p.status === "draft" ? { ...p, status: "approved", version: p.version + 1 } : p,
        );
        return saved(r, { status: "approved", approvedBy: me, approvedAt: now() });
      }
      default:
        return undefined;
    }
  }

  function settle(id: string, act: string, body: Record<string, unknown>, me: string): Answer {
    const reference = text(body.bankReference);
    const reason = text(body.reason);
    if (act === "paid" && (reference === "" || Buffer.byteLength(reference) > 64)) return fail(422, "invalid_input");
    if (act === "failed" && (chars(reason) < 3 || chars(reason) > 500)) return fail(422, "invalid_input");
    const r = runs.find((x) => x.payouts.some((p) => p.id === id));
    const p = r?.payouts.find((x) => x.id === id);
    if (r === undefined || p === undefined) return fail(404, "not_found");
    if (r.run.status !== "approved" || p.status !== "approved" || p.trial) return fail(422, "invalid_transition");
    if (p.version !== body.version) return fail(409, "version_conflict");
    p.version += 1;
    if (act === "failed") {
      p.status = "failed";
      p.failedReason = reason;
      p.items = [];
    } else {
      const row = rowOf(p.affiliateId);
      const paidAt = String(body.paidAt);
      p.status = "paid";
      p.bankReference = reference;
      p.paidAt = paidAt;
      const mine = new Set(p.items.map((i) => deps.entryOf.get(i.id)));
      for (const c of deps.commissions.filter((x) => x.status === "approved" && mine.has(x.id))) {
        c.status = "paid";
        c.paidAt = paidAt;
      }
      if (row !== undefined)
        deps.addEntry(
          row,
          "payout",
          now(),
          { approved: -p.gross, paid: p.net, taxWithheld: p.taxWithheld },
          "",
          NAME[me],
        );
    }
    if (!r.payouts.some((x) => x.status === "approved" || x.status === "draft"))
      saved(r, { status: "closed", closedAt: now() });
    return { status: 200, body: payoutView(p, false) };
  }

  /** Tệp giả: chữ ngăn bằng tab. Số tài khoản đầy đủ (bịa) chỉ có ở đây, như tệp thật. */
  function exportFile(r: FakeRun): Answer {
    if (r.run.status === "cancelled") return fail(422, "invalid_transition");
    if (unverified(r)) return profileError();
    const rows = r.payouts
      .filter((p) => p.status === "approved" || p.status === "paid" || (p.status === "draft" && p.trial))
      .map((p) => {
        const f = rowOf(p.affiliateId)?.profile;
        return [p.affiliateCode, f?.accountHolder, f?.bankName, f?.bankAccount, p.net].join("\t");
      });
    return {
      status: 200,
      body: null,
      raw: rows.join("\n"),
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="hoa-hong-ctv-${r.run.period}-${r.run.kind}.xlsx"`,
      },
    };
  }

  /** ?thu=40-khoan (0, 1…): kỳ nháp có đúng chừng ấy khoản chi, chỉ để xem bảng. */
  function sized(r: FakeRun, n: number): FakeRun {
    const people = deps.rows.filter((x) => x.affiliate.code !== undefined && x.profile !== null);
    return {
      run: r.run,
      payouts: Array.from({ length: n }, (_, i): FakePayout => {
        const a = people[i % people.length]?.affiliate;
        const gross = 215_000 + ((i * 7) % 40) * 163_500;
        const tax = gross >= r.run.tax.threshold ? Math.floor((gross * r.run.tax.rateBp) / 10_000) : 0;
        return {
          id: uid(900_000 + i),
          runId: r.run.id,
          affiliateId: a?.id ?? "",
          affiliateCode: a?.code ?? "",
          affiliateName: a?.fullName ?? "",
          trial: false,
          gross,
          taxWithheld: tax,
          net: gross - tax,
          status: r.run.status === "approved" ? "approved" : "draft",
          blockedReasons: [],
          blockedLabels: [],
          carryReason: "",
          failedReason: "",
          version: 1,
          items: [],
          orderCount: 3 + (i % 128),
          recipientCount: 2 + (i % 57),
          staffAssignedCount: i % 3 === 0 ? 1 + (i % 12) : 0,
          releasedCount: i % 4 === 0 ? 2 : 0,
        };
      }),
    };
  }

  /** Một lần: ca lỗi chỉ xảy ra ở lần bấm đầu, làm theo lời nhắc thì qua. */
  const happened = new Set<string>();
  function mishap(thu: readonly string[], r: FakeRun) {
    const p = r.payouts.find((x) => x.status === "draft" || x.status === "approved");
    const row = p === undefined ? undefined : rowOf(p.affiliateId);
    if (row === undefined) return;
    if (thu.includes("hoan") && !happened.has("hoan")) {
      happened.add("hoan");
      deps.addEntry(row, "clawback", now(), { approved: -45_000 }, "Khách trả hàng sau khi lập kỳ");
    }
    if (thu.includes("ho-so") && !happened.has("ho-so") && row.profile !== null) {
      happened.add("ho-so");
      row.profile = { ...row.profile, verified: false, version: row.profile.version + 1 };
    }
  }

  /**
   * ?thu= trên màn: rong, loi-ky, cam, cham, lech (sổ khóa), chua-thue, hoan (có hàng hoàn sau khi lập), ho-so (hồ sơ
   * nhận tiền vừa đổi), la-thu-ha (đăng nhập là Thu Hà), 0-khoan, 1-khoan, 40-khoan, bo-<quyền>.
   */
  function handle(
    method: string,
    path: string,
    body: Record<string, unknown>,
    thu: readonly string[],
    once: (work: () => Answer) => Answer,
  ): Answer | undefined {
    const m = /^\/affiliate-(payout-runs|payouts)(?:\/([^/]+))?(?:\/([a-z-]+))?$/u.exec(path);
    if (m === null) return undefined;
    const [, kind, id, act] = m;
    const can = (p: string) => !thu.includes(`bo-${p}`);
    const s = deps.settings(thu);
    const me = thu.includes("la-thu-ha") ? OTHER : ME;
    if (kind === "payouts") {
      if (method !== "POST" || id === undefined || (act !== "paid" && act !== "failed")) return undefined;
      return can("affiliate.payout.approve") ? once(() => settle(id, act, body, me)) : fail(403, "forbidden");
    }
    if (method === "GET") {
      if (thu.includes("cham")) return { status: 200, body: null, hang: true };
      if (thu.includes("cam")) return fail(403, "forbidden");
      if (thu.includes("loi-ky")) return fail(500, "internal");
    }
    if (id === undefined) {
      if (method === "POST")
        return can("affiliate.payout.prepare") ? once(() => create(body, s, me)) : fail(403, "forbidden");
      const items = thu.includes("rong")
        ? []
        : runs.map(listItem).sort((a, b) => b.period.localeCompare(a.period) || b.id.localeCompare(a.id));
      const paid = runs.flatMap((r) => r.payouts).filter((p) => p.status === "paid");
      return {
        status: 200,
        body: {
          items,
          year: {
            net: paid.reduce((n, p) => n + p.net, 0),
            tax: paid.reduce((n, p) => n + p.taxWithheld, 0),
            runs: new Set(paid.map((p) => p.runId)).size,
          },
        },
      };
    }
    const r = runs.find((x) => x.run.id === id);
    if (r === undefined) return fail(404, "not_found");
    if (method === "GET" && act === undefined) {
      const n = thu.map((t) => /^(\d+)-khoan$/u.exec(t)?.[1]).find((x) => x !== undefined);
      if (n !== undefined) return { status: 200, body: detail(sized(r, Number(n))) };
      if (thu.includes("chua-thue") && r.run.status === "draft") {
        const run = { ...r.run, tax: s.tax };
        const kept = r.payouts;
        r.payouts = [];
        const payouts = build(run);
        r.payouts = kept;
        return { status: 200, body: detail({ run, payouts }) };
      }
      return { status: 200, body: detail(r) };
    }
    if (method === "GET" && act === "export") {
      if (!can("affiliate.payout_profile.read")) return fail(403, "forbidden");
      mishap(thu, r);
      return exportFile(r);
    }
    if (method !== "POST" || act === undefined) return undefined;
    const need =
      act === "approve" || act === "complete-trial" ? "affiliate.payout.approve" : "affiliate.payout.prepare";
    if (!can(need)) return fail(403, "forbidden");
    if (act === "approve") mishap(thu, r);
    return once(() => change(r, act, body, s, me) ?? fail(404, "not_found"));
  }

  /** Khoản chi (kỳ thật, chưa nhả) có dòng sổ của hoa hồng này. */
  function payoutsOf(commissionId: string): CommissionPayoutRef[] {
    return runs
      .filter((r) => r.run.kind === "real")
      .flatMap((r) =>
        r.payouts
          .filter((p) => p.items.some((i) => deps.entryOf.get(i.id) === commissionId))
          .map((p) => ({
            payoutId: p.id,
            period: r.run.period,
            status: p.status,
            ...(p.paidAt === undefined ? {} : { paidAt: p.paidAt }),
            referenceLast4: (p.bankReference ?? "").slice(-4),
          })),
      );
  }

  return { handle, payoutsOf };
}
