// Luật của màn Cài đặt CTV (plan việc 6): bốn điều kiện mở, thân gửi khi lưu, tỷ lệ phần trăm, quy tắc.
import { describe, expect, it } from "vitest";
import type { AffiliateTermsList, CommissionRule, PayoutRun } from "../../../api";
import {
  buildRule,
  formOf,
  missingFor,
  openConditions,
  rateBp,
  ratePercent,
  ruleState,
  toRequest,
  validateRule,
  validateSettings,
  type RuleDraft,
} from "./settingsRules";
import type { Settings } from "../newApi";

const NOW = Date.parse("2026-12-25T03:00:00Z");

const server: Settings = {
  mode: "off",
  model: "last_click",
  windowDays: 7,
  codeBeatsLink: true,
  proxyOrders: true,
  approveWaitDays: 14,
  requireCodSettled: true,
  payoutThreshold: 200_000,
  twoPersonPayout: true,
  twoPersonRules: true,
  pilotMaxActive: 40,
  openTiers: ["ctv", "koc"],
  burstThreshold: 3,
  buyerHoldAmount: 3_000_000,
  buyerHoldDays: 30,
  tax: { rateBp: 1000, threshold: 5_000_000, confirmedAt: "2026-12-01T00:00:00Z" },
  taxNote: "Đã hỏi chị kế toán",
  payoutsLocked: true,
  activeCount: 12,
  version: 7,
};

const rule = (more: Partial<CommissionRule> = {}): CommissionRule => ({
  id: "r1",
  ruleKey: "k1",
  ruleVersion: 1,
  name: "Mặc định",
  scope: "default",
  affiliateCode: "",
  productName: "",
  rateBp: 1000,
  status: "approved",
  validFrom: "2026-12-01T00:00:00Z",
  createdAt: "2026-12-01T00:00:00Z",
  ...more,
});
const terms: AffiliateTermsList = { items: [], currentId: "t1" };
const trial = (more: Partial<PayoutRun> = {}) => ({ kind: "trial", status: "closed", ...more }) as PayoutRun;
const done = (s: Settings, rules: CommissionRule[], t: AffiliateTermsList, runs: PayoutRun[]) =>
  openConditions(s, rules, t, runs, NOW)
    .filter((c) => !c.done)
    .map((c) => c.id);

describe("openConditions", () => {
  it("đủ cả bốn", () => {
    expect(openConditions(server, [rule()], terms, [trial()], NOW).map((c) => [c.id, c.done])).toEqual([
      ["default_rule", true],
      ["published_terms", true],
      ["trial_run", true],
      ["tax_confirmation", true],
    ]);
  });

  it("thiếu cái nào chỉ cái đó", () => {
    expect(done(server, [], terms, [trial()])).toEqual(["default_rule"]);
    expect(done(server, [rule()], { items: [] }, [trial()])).toEqual(["published_terms"]);
    expect(done(server, [rule()], terms, [trial({ status: "draft" }), trial({ kind: "real" })])).toEqual(["trial_run"]);
    const noTax = { ...server, tax: { rateBp: 1000, threshold: 5_000_000 } };
    expect(done(noTax, [rule()], terms, [trial()])).toEqual(["tax_confirmation"]);
  });

  it("quy tắc mặc định phải đã duyệt và đang hiệu lực", () => {
    for (const bad of [
      rule({ status: "draft" }),
      rule({ status: "retired" }),
      rule({ scope: "tier" }),
      rule({ validFrom: "2027-01-01T00:00:00Z" }),
      rule({ validTo: "2026-12-20T00:00:00Z" }),
    ])
      expect(done(server, [bad], terms, [trial()])).toEqual(["default_rule"]);
  });

  it("Thử chỉ cần quy tắc và điều khoản; Mở cần cả bốn; Tắt không cần gì", () => {
    const none = openConditions({ ...server, tax: { rateBp: 1000, threshold: 0 } }, [], { items: [] }, [], NOW);
    expect(missingFor("off", none)).toHaveLength(0);
    expect(missingFor("pilot", none).map((c) => c.id)).toEqual(["default_rule", "published_terms"]);
    expect(missingFor("on", none)).toHaveLength(4);
  });
});

describe("toRequest", () => {
  it("giữ nguyên mọi trường màn không cho sửa, ô tiền thu hộ luôn tắt", () => {
    expect(toRequest(formOf(server), server)).toEqual({ ...server, requireCodSettled: false });
  });

  it("chỉ đổi ô đã sửa; hai người duyệt kỳ chi theo máy chủ", () => {
    const form = {
      ...formOf(server),
      mode: "pilot" as const,
      windowDays: "10",
      payoutThreshold: "300.000",
      taxRate: "7,5",
    };
    expect(toRequest(form, { ...server, twoPersonPayout: false, version: 9 })).toEqual({
      ...server,
      twoPersonPayout: false,
      version: 9,
      mode: "pilot",
      windowDays: 10,
      payoutThreshold: 300_000,
      tax: { ...server.tax, rateBp: 750 },
      requireCodSettled: false,
    });
  });
});

describe("validateSettings", () => {
  it("đúng giới hạn của máy chủ", () => {
    expect(validateSettings(formOf(server))).toEqual({});
    expect(
      Object.keys(
        validateSettings({
          ...formOf(server),
          windowDays: "31",
          approveWaitDays: "61",
          buyerHoldAmount: "99.999",
          buyerHoldDays: "91",
          payoutThreshold: "50.000.001",
          taxRate: "31",
          taxThreshold: "",
        }),
      ),
    ).toEqual([
      "windowDays",
      "approveWaitDays",
      "buyerHoldAmount",
      "buyerHoldDays",
      "payoutThreshold",
      "taxRate",
      "taxThreshold",
    ]);
  });
});

describe("ratePercent, rateBp", () => {
  it("10% ↔ 1000, trên 30% → lỗi", () => {
    expect(ratePercent(1000)).toBe("10");
    expect(rateBp("10")).toBe(1000);
    expect(ratePercent(750)).toBe("7,5");
    expect(rateBp("7,5")).toBe(750);
    expect(rateBp("30")).toBe(3000);
    for (const bad of ["30,01", "31", "-1", "", "abc", "1,234"]) expect(rateBp(bad)).toBeNull();
  });
});

describe("quy tắc", () => {
  const draft: RuleDraft = {
    name: " Áo  sơ mi ",
    scope: "product",
    tier: "ctv",
    affiliateId: "",
    goods: "product",
    productId: "p1",
    categoryId: "",
    rate: "15",
    from: "",
    to: "",
  };

  it("chỉ gửi trường đúng phạm vi", () => {
    expect(buildRule({ ...draft, affiliateId: "a9", from: "2026-12-26", to: "2026-12-31" }, "k1")).toEqual({
      ruleKey: "k1",
      name: "Áo sơ mi",
      scope: "product",
      productId: "p1",
      rateBp: 1500,
      validFrom: "2026-12-26T00:00:00+07:00",
      validTo: "2026-12-31T23:59:59+07:00",
    });
    expect(buildRule({ ...draft, scope: "tier", tier: "koc" })).toEqual({
      name: "Áo sơ mi",
      scope: "tier",
      tier: "koc",
      rateBp: 1500,
    });
  });

  it("không lùi ngày bắt đầu, không quá 30%, đủ đối tượng", () => {
    expect(validateRule(draft, "2026-12-25")).toEqual({});
    // Hôm nay cũng bị: máy chủ tính từ 0 giờ, đã qua.
    expect(validateRule({ ...draft, from: "2026-12-25" }, "2026-12-25").from).toBeDefined();
    expect(validateRule({ ...draft, rate: "31" }, "2026-12-25").rate).toBeDefined();
    expect(validateRule({ ...draft, productId: "" }, "2026-12-25").target).toBeDefined();
    // Thiếu CTV báo ở ô CTV, không báo ở ô sản phẩm.
    expect(validateRule({ ...draft, scope: "affiliate" }, "2026-12-25")).toEqual({ ctv: "Chọn CTV" });
    expect(validateRule({ ...draft, from: "2026-12-30", to: "2026-12-29" }, "2026-12-25").to).toBeDefined();
  });

  it("Riêng CTV: chọn một sản phẩm mà bỏ trống thì không lưu, kẻo áp cho mọi sản phẩm", () => {
    const own: RuleDraft = { ...draft, scope: "affiliate", affiliateId: "a9", productId: "" };
    expect(validateRule(own, "2026-12-25")).toEqual({ target: "Chọn sản phẩm" });
    expect(validateRule({ ...own, goods: "category" }, "2026-12-25")).toEqual({ target: "Chọn danh mục" });
    expect(validateRule({ ...own, goods: "all" }, "2026-12-25")).toEqual({});
  });

  it("trạng thái theo ngày hiệu lực", () => {
    expect(ruleState(rule(), NOW)).toBe("active");
    expect(ruleState(rule({ validFrom: "2027-01-01T00:00:00Z" }), NOW)).toBe("scheduled");
    expect(ruleState(rule({ validTo: "2026-12-20T00:00:00Z" }), NOW)).toBe("ended");
    expect(ruleState(rule({ status: "draft" }), NOW)).toBe("draft");
    expect(ruleState(rule({ status: "retired" }), NOW)).toBe("retired");
  });
});
