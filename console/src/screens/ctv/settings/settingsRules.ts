// Luật của màn Cài đặt CTV (plan docs/plan/ctv.md việc 6): điều kiện mở chương trình, thân gửi khi lưu, ô nhập.
// Giới hạn và điều kiện chép theo internal/modules/affiliate (settings.go, rules.go).
import type {
  AffiliateSettings,
  AffiliateTerms,
  AffiliateTermsList,
  AffiliateTier,
  CommissionRule,
  CreateCommissionRuleRequest,
  CreateTermsRequest,
  PayoutRun,
} from "../../../api";
import { moneyInput, parseMoney, type Hue } from "../../../shared/khung";

export type Mode = AffiliateSettings["mode"];
export type Model = AffiliateSettings["model"];

export const MODE_TEXT: Readonly<Record<Mode, string>> = { off: "Tắt", pilot: "Thử", on: "Mở" };

export type ConditionId = "default_rule" | "published_terms" | "trial_run" | "tax_confirmation";
export interface Condition {
  id: ConditionId;
  text: string;
  done: boolean;
}

/** Đã duyệt và đang hiệu lực, hoặc chờ tới ngày, hết hạn, đã ngừng. */
export type RuleState = "draft" | "active" | "scheduled" | "ended" | "retired";

export const RULE_STATE_TEXT: Readonly<Record<RuleState, string>> = {
  draft: "Nháp",
  active: "Đang dùng",
  scheduled: "Chờ tới ngày",
  ended: "Hết hạn",
  retired: "Đã ngừng",
};
export const RULE_STATE_HUE: Readonly<Record<RuleState, Hue>> = {
  draft: "amber",
  active: "green",
  scheduled: "sky",
  ended: "gray",
  retired: "gray",
};

export function ruleState(r: CommissionRule, now = Date.now()): RuleState {
  if (r.status !== "approved") return r.status;
  if (r.validTo !== undefined && Date.parse(r.validTo) <= now) return "ended";
  return r.validFrom !== undefined && Date.parse(r.validFrom) > now ? "scheduled" : "active";
}

/** Bốn điều kiện để Mở; chế độ Thử chỉ cần hai điều đầu (missingFor). */
export function openConditions(
  settings: AffiliateSettings,
  rules: readonly CommissionRule[],
  terms: AffiliateTermsList,
  runs: readonly PayoutRun[],
  now = Date.now(),
): Condition[] {
  return [
    {
      id: "default_rule",
      text: "Có quy tắc mặc định đã duyệt",
      done: rules.some((r) => r.scope === "default" && ruleState(r, now) === "active"),
    },
    { id: "published_terms", text: "Điều khoản đã phát hành", done: terms.currentId !== undefined },
    {
      id: "trial_run",
      text: "Đã xong một kỳ thử",
      done: runs.some((r) => r.kind === "trial" && r.status === "closed"),
    },
    { id: "tax_confirmation", text: "Đã xác nhận thuế", done: settings.tax.confirmedAt !== undefined },
  ];
}

export function missingFor(mode: Mode, conditions: readonly Condition[]): Condition[] {
  if (mode === "off") return [];
  return conditions.filter((c) => !c.done && (mode === "on" || c.id === "default_rule" || c.id === "published_terms"));
}

/** Ô của tab Chương trình mà màn cho sửa; số giữ dạng chữ đang gõ. */
export interface SettingsForm {
  mode: Mode;
  model: Model;
  windowDays: string;
  codeBeatsLink: boolean;
  proxyOrders: boolean;
  buyerHoldAmount: string;
  buyerHoldDays: string;
  approveWaitDays: string;
  payoutThreshold: string;
  taxRate: string;
  taxThreshold: string;
}

/** 1000 phần vạn → "10". */
export const ratePercent = (bp: number) => String(bp / 100).replace(".", ",");

/** "10", "7,5" → phần vạn; sai dạng, âm, trên 30% → null. */
export function rateBp(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,2}(?:[.,]\d{1,2})?$/u.test(t)) return null;
  const bp = Math.round(Number(t.replace(",", ".")) * 100);
  return bp <= 3000 ? bp : null;
}

const whole = (text: string, min: number, max: number): number | null => {
  const t = text.trim();
  const n = Number(t);
  return /^\d+$/u.test(t) && n >= min && n <= max ? n : null;
};
const money = (text: string, max: number, min = 0): number | null => {
  const n = parseMoney(text);
  return n !== null && n >= min && n <= max ? n : null;
};

export const formOf = (s: AffiliateSettings): SettingsForm => ({
  mode: s.mode,
  model: s.model,
  windowDays: String(s.windowDays),
  codeBeatsLink: s.codeBeatsLink,
  proxyOrders: s.proxyOrders,
  buyerHoldAmount: moneyInput(s.buyerHoldAmount ?? 3_000_000),
  buyerHoldDays: String(s.buyerHoldDays ?? 30),
  approveWaitDays: String(s.approveWaitDays),
  payoutThreshold: moneyInput(s.payoutThreshold),
  taxRate: ratePercent(s.tax.rateBp),
  taxThreshold: moneyInput(s.tax.threshold),
});

const parsed = (f: SettingsForm) => ({
  windowDays: whole(f.windowDays, 1, 30),
  approveWaitDays: whole(f.approveWaitDays, 0, 60),
  buyerHoldAmount: money(f.buyerHoldAmount, 1_000_000_000, 100_000),
  buyerHoldDays: whole(f.buyerHoldDays, 1, 90),
  payoutThreshold: money(f.payoutThreshold, 50_000_000),
  taxRate: rateBp(f.taxRate),
  taxThreshold: money(f.taxThreshold, 1_000_000_000),
});

export type SettingsErrors = Partial<Record<keyof ReturnType<typeof parsed>, string>>;

const RANGE: Required<SettingsErrors> = {
  windowDays: "Nhập số ngày từ 1 đến 30",
  approveWaitDays: "Nhập số ngày từ 0 đến 60",
  buyerHoldAmount: "Nhập số tiền từ 100.000đ đến 1.000.000.000đ",
  buyerHoldDays: "Nhập số ngày từ 1 đến 90",
  payoutThreshold: "Nhập số tiền từ 0 đến 50.000.000đ",
  taxRate: "Nhập tỷ lệ từ 0 đến 30%",
  taxThreshold: "Nhập số tiền từ 0 đến 1.000.000.000đ",
};

export function validateSettings(f: SettingsForm): SettingsErrors {
  const v = parsed(f);
  const out: SettingsErrors = {};
  for (const key of [
    "windowDays",
    "approveWaitDays",
    "buyerHoldAmount",
    "buyerHoldDays",
    "payoutThreshold",
    "taxRate",
    "taxThreshold",
  ] as const)
    if (v[key] === null) out[key] = RANGE[key];
  return out;
}

/**
 * Máy chủ thay cả cài đặt: lấy bản máy chủ, chỉ đè ô màn cho sửa. Điều kiện tiền thu hộ luôn tắt (chủ shop 24/12).
 * Gọi sau khi validateSettings không còn lỗi.
 */
export function toRequest(f: SettingsForm, server: AffiliateSettings): AffiliateSettings {
  const v = parsed(f);
  return {
    ...server,
    mode: f.mode,
    model: f.model,
    codeBeatsLink: f.codeBeatsLink,
    proxyOrders: f.proxyOrders,
    windowDays: v.windowDays ?? server.windowDays,
    approveWaitDays: v.approveWaitDays ?? server.approveWaitDays,
    // Hai mốc giữ không bắt buộc trong API: máy chủ không trả thì không gửi, để máy chủ giữ số đang có.
    ...(server.buyerHoldAmount === undefined
      ? {}
      : { buyerHoldAmount: v.buyerHoldAmount ?? server.buyerHoldAmount, buyerHoldDays: v.buyerHoldDays ?? 30 }),
    payoutThreshold: v.payoutThreshold ?? server.payoutThreshold,
    tax: { ...server.tax, rateBp: v.taxRate ?? server.tax.rateBp, threshold: v.taxThreshold ?? server.tax.threshold },
    requireCodSettled: false,
  };
}

// Quy tắc hoa hồng.

/** Hôm nay ở Việt Nam, dạng 2026-12-25. */
export const todayVN = (now = Date.now()) => new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);

export type Scope = CommissionRule["scope"];
export const SCOPES: readonly Scope[] = ["default", "tier", "product", "affiliate"];
export const SCOPE_TEXT: Readonly<Record<Scope, string>> = {
  default: "Mặc định",
  tier: "Nhóm",
  product: "Sản phẩm",
  affiliate: "Riêng CTV",
};

/** Ô của popup tạo quy tắc; chuỗi rỗng là chưa chọn. */
export interface RuleDraft {
  name: string;
  scope: Scope;
  tier: AffiliateTier;
  affiliateId: string;
  /** Áp cho gì; "all" chỉ có ở Riêng CTV. */
  goods: "all" | "product" | "category";
  productId: string;
  categoryId: string;
  rate: string;
  /** Ngày dạng 2026-12-26, giờ Việt Nam. */
  from: string;
  to: string;
}

const spaced = (s: string) => s.trim().replace(/\s+/gu, " ");

export type RuleErrors = Partial<Record<"name" | "ctv" | "target" | "rate" | "from" | "to", string>>;

/** `today`: ngày hôm nay ở Việt Nam. Bỏ trống ngày bắt đầu là từ lúc duyệt. */
export function validateRule(d: RuleDraft, today: string): RuleErrors {
  const out: RuleErrors = {};
  const name = Array.from(spaced(d.name)).length;
  if (name < 1 || name > 120) out.name = "Nhập tên, tối đa 120 chữ";
  if (d.scope === "affiliate" && d.affiliateId === "") out.ctv = "Chọn CTV";
  // Bỏ trống mà vẫn lưu ở Riêng CTV thì quy tắc áp cho mọi sản phẩm.
  if (
    (d.scope === "product" || d.scope === "affiliate") &&
    d.goods !== "all" &&
    d.productId === "" &&
    d.categoryId === ""
  )
    out.target = d.goods === "product" ? "Chọn sản phẩm" : "Chọn danh mục";
  if (rateBp(d.rate) === null) out.rate = "Nhập tỷ lệ từ 0 đến 30%";
  if (d.from !== "" && d.from <= today) out.from = "Chọn ngày sau hôm nay, hoặc bỏ trống để tính từ lúc duyệt";
  if (d.to !== "" && d.to < (d.from === "" ? today : d.from)) out.to = "Ngày kết thúc phải từ ngày bắt đầu";
  return out;
}

/** Chỉ gửi trường đúng phạm vi (máy chủ từ chối trường thừa). `ruleKey`: phiên bản mới của quy tắc đó. */
export function buildRule(d: RuleDraft, ruleKey?: string): CreateCommissionRuleRequest {
  const product = d.scope === "product" || d.scope === "affiliate";
  return {
    ...(ruleKey === undefined ? {} : { ruleKey }),
    name: spaced(d.name),
    scope: d.scope,
    ...(d.scope === "tier" ? { tier: d.tier } : {}),
    ...(d.scope === "affiliate" ? { affiliateId: d.affiliateId } : {}),
    ...(product && d.productId !== "" ? { productId: d.productId } : {}),
    ...(product && d.productId === "" && d.categoryId !== "" ? { categoryId: d.categoryId } : {}),
    rateBp: rateBp(d.rate) ?? 0,
    ...(d.from === "" ? {} : { validFrom: `${d.from}T00:00:00+07:00` }),
    ...(d.to === "" ? {} : { validTo: `${d.to}T23:59:59+07:00` }),
  };
}

// Điều khoản.

export type TermsState = "draft" | "current" | "old";
export const TERMS_TEXT: Readonly<Record<TermsState, string>> = { draft: "Nháp", current: "Đang dùng", old: "Bản cũ" };
export const termsState = (t: AffiliateTerms, currentId: string | undefined): TermsState =>
  !t.published ? "draft" : t.id === currentId ? "current" : "old";

/** Cùng giới hạn với máy chủ (CreateTerms). */
export function validateTerms(d: CreateTermsRequest): Partial<Record<keyof CreateTermsRequest, string>> {
  const out: Partial<Record<keyof CreateTermsRequest, string>> = {};
  if (!/^\d{4}-\d{2}-\d{2}(?:\.\d{1,2})?$/u.test(d.version.trim()))
    out.version = "Ghi dạng năm-tháng-ngày, VD: 2026-12-25";
  const title = Array.from(d.title.trim()).length;
  if (title < 1 || title > 160) out.title = "Nhập tiêu đề, tối đa 160 chữ";
  const body = Array.from(d.body.trim()).length;
  if (body < 1 || body > 50_000) out.body = "Nhập nội dung điều khoản";
  return out;
}

// Đối soát sổ: mã C1..C6 của queries/affiliate/report.sql (ReconcileFindings).

const FINDINGS: Readonly<Record<string, { text: string; what: string }>> = {
  C1: { text: "Tổng các ngăn của sổ khác 0", what: "CTV" },
  C2: { text: "Số chờ duyệt trong sổ khác hoa hồng đang chờ duyệt", what: "CTV" },
  C3: { text: "Số đã trả và thuế trong sổ khác các khoản đã trả", what: "CTV" },
  C4: { text: "Tổng đã ghi nhận khác hoa hồng còn hiệu lực cộng điều chỉnh", what: "CTV" },
  C5: { text: "Khoản chi khác tổng các dòng hoa hồng trong khoản", what: "Khoản" },
  C6: { text: "Đơn được ghi cho CTV không còn tồn tại", what: "Ghi nhận" },
};
export const findingText = (check: string) => FINDINGS[check] ?? { text: `Chỗ lệch loại ${check}`, what: "Mã" };
