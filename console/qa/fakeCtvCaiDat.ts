// Cài đặt CTV giả (plan docs/plan/ctv.md việc 6): cài đặt, quy tắc, điều khoản, đối soát; cùng quyền, thứ tự kiểm và mã
// lỗi với internal/modules/affiliate. ?thu= trên màn: chua-mo (chương trình tắt, chưa đủ điều kiện), chua-thue, lech
// (sổ lệch), khop-lai (đang khóa, đã khớp), rong (chưa có quy tắc, điều khoản, lần đối soát), cham-cd (đang tải),
// cham-luu (đang lưu), loi-cd (lỗi đọc), cam-cd (403), nguoi-khac (người khác lưu trước), mot-nguoi.
import type { AffiliateReconcileRun, AffiliateTerms, CommissionRule, VariantSearchHit } from "../src/api/index.ts";
import type { Settings } from "../src/screens/ctv/newApi.ts";
import { CATEGORIES } from "./fakeDanhMuc.ts";
import { donGia } from "./fakeDon.ts";
import type { Answer, FakeCtvRow } from "./fakeCtv.ts";

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const uid = (n: number) => `0195f3b2-0032-7000-8000-${n.toString(16).padStart(12, "0")}`;
const fail = (status: number, error: string): Answer => ({ status, body: { error, request_id: "gia-1" } });
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const chars = (s: string) => Array.from(s).length;
const between = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && Number(v) >= lo && Number(v) <= hi;

interface Deps {
  rows: readonly FakeCtvRow[];
  trialClosed: () => boolean;
}

function variants(): VariantSearchHit[] {
  const url = new URL("http://gia/api/v1/catalog/variants/search?q=&limit=100000");
  return (donGia("GET", url, {})?.body ?? []) as VariantSearchHit[];
}

export function caiDatGia(deps: Deps) {
  let saved: Settings = {
    mode: "pilot",
    model: "last_click",
    windowDays: 7,
    codeBeatsLink: true,
    proxyOrders: false,
    approveWaitDays: 14,
    requireCodSettled: false,
    payoutThreshold: 200_000,
    twoPersonPayout: true,
    twoPersonRules: false,
    pilotMaxActive: 30,
    openTiers: ["ctv", "koc", "strategic"],
    burstThreshold: 3,
    buyerHoldAmount: 3_000_000,
    buyerHoldDays: 30,
    tax: { rateBp: 1000, threshold: 5_000_000, confirmedAt: ago(100) },
    taxNote: "Đã hỏi chị Lan, kế toán, ngày 16/09/2026",
    payoutsLocked: false,
    version: 1,
  };
  let rules: CommissionRule[] | null = null;
  let terms: AffiliateTerms[] | null = null;
  let extraRuns: AffiliateReconcileRun[] = [];
  let unlocked = false;
  let collided = false;
  let next = 100;

  const settings = (thu: readonly string[]): Settings => {
    const tax = { ...saved.tax };
    if (thu.includes("chua-thue") || thu.includes("chua-mo")) delete tax.confirmedAt;
    return {
      ...saved,
      ...(thu.includes("chua-mo") ? { mode: "off" as const } : {}),
      ...(thu.includes("mot-nguoi") ? { twoPersonPayout: false } : {}),
      tax,
      payoutsLocked: (thu.includes("lech") || thu.includes("khop-lai")) && !unlocked,
      activeCount: deps.rows.filter((r) => r.affiliate.status === "active").length,
    };
  };

  const rule = (n: number, more: Partial<CommissionRule>): CommissionRule => ({
    id: uid(n),
    ruleKey: uid(n + 50),
    ruleVersion: 1,
    name: "",
    scope: "default",
    affiliateCode: "",
    productName: "",
    rateBp: 1000,
    status: "approved",
    validFrom: ago(90),
    createdAt: ago(91),
    approvedAt: ago(90),
    ...more,
  });
  const seedRules = (): CommissionRule[] => {
    const v = variants();
    const long = [...v].sort((a, b) => b.productName.length - a.productName.length)[0];
    const ctv = deps.rows.filter((r) => r.affiliate.status === "active");
    const key = uid(1);
    return [
      rule(10, { name: "Mặc định 12% (đề xuất)", ruleKey: key, ruleVersion: 3, rateBp: 1200, status: "draft" }),
      rule(9, {
        name: "Chiến dịch Tết cho một CTV bán đầm dạ hội và đầm công sở cao cấp trên kênh video ngắn",
        scope: "affiliate",
        affiliateId: ctv[1]?.affiliate.id ?? "",
        affiliateCode: ctv[1]?.affiliate.code ?? "",
        ...(long === undefined ? {} : { productId: long.productId, productName: long.productName }),
        rateBp: 2000,
        validFrom: ago(-7),
        validTo: ago(-40),
      }),
      rule(8, { name: "KOC", scope: "tier", tier: "koc", rateBp: 1500 }),
      rule(7, {
        name: "Áo sơ mi",
        scope: "product",
        categoryId: CATEGORIES[1]?.id ?? "",
        rateBp: 800,
      }),
      rule(6, {
        name: "Xả hàng tồn",
        scope: "product",
        productId: v[0]?.productId ?? "",
        productName: v[0]?.productName ?? "",
        rateBp: 500,
        validFrom: ago(60),
        validTo: ago(20),
      }),
      rule(5, { name: "Mặc định 10%", ruleKey: key, ruleVersion: 2 }),
      rule(4, {
        name: "Đối tác chiến lược",
        scope: "tier",
        tier: "strategic",
        rateBp: 1800,
        status: "retired",
        validTo: ago(88),
      }),
      rule(3, { name: "Mặc định 5%", ruleKey: key, rateBp: 500, validFrom: ago(200), validTo: ago(90) }),
    ];
  };
  const rulesOf = (thu: readonly string[]): CommissionRule[] => {
    rules ??= seedRules();
    if (thu.includes("rong")) return [];
    // Chưa mở: quy tắc mặc định mới chỉ là nháp.
    return thu.includes("chua-mo") ? rules.filter((r) => r.scope !== "default" || r.status === "draft") : rules;
  };

  const term = (n: number, version: string, days: number, published: boolean): AffiliateTerms => ({
    id: uid(n),
    version,
    title: "Điều khoản cộng tác viên ELIMAZ",
    body: [
      "1. Ai được tham gia: người từ 18 tuổi, đã xác thực danh tính.",
      "2. Đơn được tính: đơn đặt trên website qua mã hoặc link, đã giao thành công.",
      "3. Hoa hồng được duyệt sau 14 ngày, chi mỗi tháng một lần từ 200.000đ.",
      "4. Khách hoàn hàng thì trừ lại phần hoa hồng tương ứng.",
      "5. Không giả làm shop, không chạy quảng cáo bằng tên ELIMAZ.",
      ...(n < 203
        ? []
        : [
            "6. CTV mua hàng thì đơn đó không được hoa hồng, kể cả mua qua mã của CTV khác.",
            "7. Đơn có thể bị giữ để kiểm tra trước khi tính hoa hồng.",
            "8. Mỗi CCCD chỉ dùng cho một tài khoản CTV.",
          ]),
    ].join("\n\n"),
    createdAt: ago(days + 1),
    published,
    ...(published ? { publishedAt: ago(days) } : {}),
  });
  const termsOf = (thu: readonly string[]): AffiliateTerms[] => {
    terms ??= [
      term(203, "2026-12-20", 4, false),
      term(202, "2026-10-01", 80, true),
      term(201, "2026-06-15", 190, true),
    ];
    if (thu.includes("rong")) return [];
    return thu.includes("chua-mo") ? terms.filter((t) => !t.published) : terms;
  };
  const currentOf = (list: readonly AffiliateTerms[]) =>
    list.filter((t) => t.published).sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))[0];

  const runsOf = (thu: readonly string[]): AffiliateReconcileRun[] => {
    if (thu.includes("rong")) return extraRuns;
    const mismatch = thu.includes("lech");
    const first: AffiliateReconcileRun = {
      id: uid(300),
      ranAt: ago(0.2),
      ok: !mismatch,
      findings: mismatch
        ? [
            { check: "C2", refId: uid(301), got: 120_000, want: 80_000 },
            { check: "C5", refId: uid(302), got: 0, want: 1_250_000 },
            { check: "C6", refId: uid(303), got: 0, want: 0 },
          ]
        : [],
    };
    // Lần chạy khớp trong lúc xem màn khác không che ca sổ lệch.
    return [...extraRuns.filter((r) => !mismatch || !r.ok), first];
  };

  const activeRule = (r: CommissionRule, at: number) =>
    r.approvedAt !== undefined &&
    Date.parse(r.validFrom ?? "") <= at &&
    (r.validTo === undefined || Date.parse(r.validTo) > at);

  function save(body: Record<string, unknown>, thu: readonly string[]): Answer {
    const b = body as unknown as Settings;
    const ok =
      ["off", "pilot", "on"].includes(b.mode) &&
      ["last_click", "first_click"].includes(b.model) &&
      between(b.windowDays, 1, 30) &&
      between(b.approveWaitDays, 0, 60) &&
      between(b.payoutThreshold, 0, 50_000_000) &&
      between(b.pilotMaxActive, 1, 500) &&
      between(b.burstThreshold, 2, 50) &&
      (b.buyerHoldAmount === undefined || between(b.buyerHoldAmount, 100_000, 1_000_000_000)) &&
      (b.buyerHoldDays === undefined || between(b.buyerHoldDays, 1, 90)) &&
      between(b.tax.rateBp, 0, 3000) &&
      between(b.tax.threshold, 0, 1_000_000_000);
    if (!ok) return fail(422, "invalid_input");
    const before = settings(thu);
    const changedTax = b.tax.rateBp !== before.tax.rateBp || b.tax.threshold !== before.tax.threshold;
    const tax = { rateBp: b.tax.rateBp, threshold: b.tax.threshold };
    const confirmedAt = changedTax ? undefined : before.tax.confirmedAt;
    if (b.mode !== before.mode && b.mode !== "off") {
      const current = currentOf(termsOf(thu));
      const missing =
        !rulesOf(thu).some((r) => r.scope === "default" && activeRule(r, Date.now())) ||
        current === undefined ||
        (b.mode === "on" && (!deps.trialClosed() || confirmedAt === undefined));
      if (missing) return fail(422, "policy_incomplete");
    }
    if (thu.includes("nguoi-khac") && !collided) {
      collided = true;
      saved = { ...saved, buyerHoldAmount: 5_000_000, version: saved.version + 1 };
    }
    if (b.version !== saved.version) return fail(409, "version_conflict");
    saved = {
      ...saved,
      ...b,
      tax: { ...tax, ...(confirmedAt === undefined ? {} : { confirmedAt }) },
      taxNote: changedTax ? "" : saved.taxNote,
      version: saved.version + 1,
    };
    return { status: 200, body: settings(thu) };
  }

  function createRule(body: Record<string, unknown>, thu: readonly string[]): Answer {
    const b = body as Partial<CommissionRule>;
    const name = text(b.name);
    if (name === "" || chars(name) > 120 || !between(b.rateBp, 0, 3000)) return fail(422, "invalid_input");
    const goods = [b.productId, b.categoryId].filter((x) => x !== undefined).length;
    const shape = {
      affiliate: b.affiliateId !== undefined && b.tier === undefined && goods <= 1,
      product: b.affiliateId === undefined && goods === 1,
      tier: b.tier !== undefined && b.affiliateId === undefined && goods === 0,
      default: b.tier === undefined && b.affiliateId === undefined && goods === 0,
    }[b.scope ?? "default"];
    if (!shape) return fail(422, "invalid_input");
    const olds = rulesOf(thu).filter((r) => r.ruleKey === b.ruleKey);
    if (b.ruleKey !== undefined && olds.length === 0) return fail(404, "not_found");
    const n = next++;
    const made: CommissionRule = {
      ...(b as CommissionRule),
      id: uid(n),
      ruleKey: b.ruleKey ?? uid(n + 500),
      ruleVersion: Math.max(0, ...olds.map((r) => r.ruleVersion)) + 1,
      name,
      affiliateCode: deps.rows.find((r) => r.affiliate.id === b.affiliateId)?.affiliate.code ?? "",
      productName: variants().find((v) => v.productId === b.productId)?.productName ?? "",
      status: "draft",
      createdAt: new Date().toISOString(),
    };
    rules = [made, ...(rules ?? [])];
    return { status: 201, body: made };
  }

  function ruleAction(id: string, act: string, thu: readonly string[]): Answer {
    const r = rulesOf(thu).find((x) => x.id === id);
    if (r === undefined) return fail(404, "not_found");
    const now = new Date().toISOString();
    if (act === "approve") {
      if (r.validFrom !== undefined && r.status === "draft" && Date.parse(r.validFrom) < Date.now() - 60_000) {
        // Nháp dựng sẵn có ngày bắt đầu đã qua thì coi như bỏ trống.
        if (Date.parse(r.validFrom) > Date.parse(r.createdAt) + DAY) return fail(422, "retroactive_rule");
        delete r.validFrom;
      }
      if (r.status !== "draft") return fail(422, "invalid_transition");
      r.validFrom ??= now;
      for (const old of rules ?? [])
        if (old !== r && old.ruleKey === r.ruleKey && old.status === "approved")
          if (old.validTo === undefined || old.validTo > r.validFrom) old.validTo = r.validFrom;
      r.status = "approved";
      r.approvedAt = now;
      return { status: 200, body: r };
    }
    if (r.scope === "default" && r.status === "approved" && settings(thu).mode !== "off")
      return fail(409, "default_rule_needed");
    if (r.status === "retired") return fail(404, "not_found");
    if (r.status === "approved") r.validTo = now;
    r.status = "retired";
    return { status: 200, body: r };
  }

  function preview(q: URLSearchParams, thu: readonly string[]): Answer {
    const ctv = deps.rows.find((r) => r.affiliate.id === q.get("affiliateId"));
    const variant = variants().find((v) => v.variantId === q.get("variantId"));
    if (ctv === undefined || variant === undefined) return fail(404, "not_found");
    const at = Date.parse(q.get("at") ?? new Date().toISOString());
    // Danh mục "Áo sơ mi": tìm biến thể không trả danh mục, nhận theo tên như ruleFor của fakeCtv.
    const inCategory = (r: CommissionRule) =>
      r.categoryId === undefined || (r.categoryId === CATEGORIES[1]?.id && /^sơ mi/iu.test(variant.productName));
    const rank = (r: CommissionRule) =>
      ({ affiliate: 30, product: 20, tier: 10, default: 0 })[r.scope] +
      (r.productId === undefined ? 0 : 4) +
      (r.categoryId === undefined ? 0 : 2) +
      (r.tier === undefined ? 0 : 1);
    const hit = rulesOf(thu)
      .filter(
        (r) =>
          activeRule(r, at) &&
          (r.affiliateId === undefined || r.affiliateId === ctv.affiliate.id) &&
          (r.productId === undefined || r.productId === variant.productId) &&
          inCategory(r) &&
          (r.tier === undefined || r.tier === ctv.affiliate.tier),
      )
      .sort((a, b) => rank(b) - rank(a) || (b.validFrom ?? "").localeCompare(a.validFrom ?? ""))[0];
    return { status: 200, body: hit === undefined ? { found: false } : { found: true, rule: hit } };
  }

  function handle(
    method: string,
    path: string,
    q: URLSearchParams,
    body: Record<string, unknown>,
    thu: readonly string[],
    once: (work: () => Answer) => Answer,
  ): Answer | undefined {
    if (!/^\/affiliate-(settings|commission-rules|terms|reconcile-runs)(\/|$)/u.test(path)) return undefined;
    if (method === "GET") {
      if (thu.includes("cham-cd")) return { status: 200, body: null, hang: true };
      if (thu.includes("cam-cd")) return fail(403, "forbidden");
      if (thu.includes("loi-cd")) return fail(500, "internal");
      if (path === "/affiliate-settings") return { status: 200, body: settings(thu) };
      if (path === "/affiliate-commission-rules") return { status: 200, body: { items: rulesOf(thu) } };
      if (path === "/affiliate-commission-rules/preview") return preview(q, thu);
      if (path === "/affiliate-terms") {
        const items = termsOf(thu);
        const current = currentOf(items);
        return { status: 200, body: { items, ...(current === undefined ? {} : { currentId: current.id }) } };
      }
      if (path === "/affiliate-reconcile-runs")
        return { status: 200, body: { items: runsOf(thu), payoutsLocked: settings(thu).payoutsLocked } };
      return undefined;
    }
    if (thu.includes("cham-luu")) return { status: 200, body: null, hang: true };
    const rulePath = /^\/affiliate-commission-rules\/([^/]+)\/(approve|retire)$/u.exec(path);
    const needs =
      rulePath !== null
        ? "affiliate.rules.approve"
        : path === "/affiliate-commission-rules"
          ? "affiliate.rules.manage"
          : "affiliate.settings.manage";
    if (thu.includes(`bo-${needs}`)) return fail(403, "forbidden");

    return once(() => {
      if (method === "PUT" && path === "/affiliate-settings") return save(body, thu);
      if (path === "/affiliate-settings/tax-confirmation") {
        const note = text(body.note);
        if (chars(note) < 10 || chars(note) > 500) return fail(422, "invalid_input");
        if (body.version !== saved.version) return fail(409, "version_conflict");
        saved = {
          ...saved,
          tax: { ...saved.tax, confirmedAt: new Date().toISOString() },
          taxNote: note,
          version: saved.version + 1,
        };
        return { status: 200, body: settings(thu.filter((t) => t !== "chua-thue" && t !== "chua-mo")) };
      }
      if (path === "/affiliate-settings/unlock-payouts") {
        if (!settings(thu).payoutsLocked || runsOf(thu)[0]?.ok !== true) return fail(422, "invalid_transition");
        if (body.version !== saved.version) return fail(409, "version_conflict");
        unlocked = true;
        saved = { ...saved, version: saved.version + 1 };
        return { status: 200, body: settings(thu) };
      }
      if (path === "/affiliate-commission-rules") return createRule(body, thu);
      if (rulePath !== null) return ruleAction(rulePath[1] ?? "", rulePath[2] ?? "", thu);
      if (path === "/affiliate-terms") {
        const version = text(body.version);
        const title = text(body.title);
        const content = text(body.body);
        if (!/^\d{4}-\d{2}-\d{2}(\.\d{1,2})?$/u.test(version) || title === "" || chars(title) > 160 || content === "")
          return fail(422, "invalid_input");
        if (termsOf(thu).some((t) => t.version === version)) return fail(409, "terms_exists");
        const made: AffiliateTerms = {
          id: uid(next++),
          version,
          title,
          body: content,
          createdAt: new Date().toISOString(),
          published: false,
        };
        terms = [made, ...(terms ?? [])];
        return { status: 201, body: made };
      }
      const publish = /^\/affiliate-terms\/([^/]+)\/publish$/u.exec(path)?.[1];
      if (publish !== undefined) {
        const t = termsOf(thu).find((x) => x.id === publish);
        if (t === undefined) return fail(404, "not_found");
        if (t.published) return fail(422, "invalid_transition");
        t.published = true;
        t.publishedAt = new Date().toISOString();
        for (const r of deps.rows) r.affiliate.termsAccepted = false;
        return { status: 200, body: t };
      }
      if (path === "/affiliate-reconcile-runs") {
        const ok = !thu.includes("lech");
        const made: AffiliateReconcileRun = {
          id: uid(next++),
          ranAt: new Date().toISOString(),
          ok,
          findings: ok ? [] : (runsOf(thu)[0]?.findings ?? []),
        };
        extraRuns = [made, ...extraRuns];
        return { status: 201, body: made };
      }
      return fail(404, "not_found");
    });
  }

  return { settings, handle };
}
