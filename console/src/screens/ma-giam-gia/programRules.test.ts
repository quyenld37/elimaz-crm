import { describe, expect, it } from "vitest";
import type { Program } from "./programApi";
import { describeTerms, discountOf, lastDay, rowActions } from "./programRules";

const NO_MAX: Program = {
  kind: "coupon",
  id: "1",
  name: "Mã 20/10",
  code: "PN2010",
  prefix: "",
  codeLength: 6,
  purpose: "manual",
  quantity: 1,
  usedCount: 0,
  givenCount: 0,
  discountKind: "percent",
  value: 1000,
  minSubtotal: 300_000,
  validFrom: "2026-12-01T17:00:00Z",
  validTo: "2026-12-31T17:00:00Z",
  status: "active",
  state: "running",
  nearlyUsedUp: false,
  maxUses: 1,
  version: 1,
  createdAt: "2026-12-01T03:00:00Z",
};
const P: Program = { ...NO_MAX, maxDiscount: 50_000 };

describe("describeTerms", () => {
  it("viết đủ mức giảm, trần, đơn tối thiểu", () => {
    expect(describeTerms(P)).toBe("Giảm 10%, tối đa 50.000đ, đơn từ 300.000đ");
    expect(describeTerms({ ...NO_MAX, discountKind: "fixed", value: 50_000, minSubtotal: 0 })).toBe(
      "Giảm 50.000đ, mọi đơn",
    );
    expect(describeTerms({ ...NO_MAX, value: 1250 })).toBe("Giảm 12,5%, đơn từ 300.000đ");
  });
});

describe("discountOf, cùng luật với promotion.amountOf của máy chủ", () => {
  it("phần trăm: làm tròn xuống, chặn bởi trần, dưới đơn tối thiểu thì 0", () => {
    expect(discountOf({ ...P, minSubtotal: 0 }, 500_000)).toBe(50_000);
    expect(discountOf({ ...P, minSubtotal: 0 }, 1_000_000)).toBe(50_000);
    expect(discountOf({ ...NO_MAX, minSubtotal: 0, value: 333 }, 99_999)).toBe(3_329);
    expect(discountOf(P, 299_999)).toBe(0);
    expect(discountOf(P, 300_000)).toBe(30_000);
  });
  it("tiền mặt: không giảm quá tiền hàng", () => {
    expect(discountOf({ ...NO_MAX, discountKind: "fixed", value: 100_000, minSubtotal: 0 }, 80_000)).toBe(80_000);
  });
});

describe("rowActions", () => {
  it("chưa ai dùng, chưa tặng: sửa, tắt, xóa", () => {
    expect(rowActions(P)).toEqual(["edit", "disable", "delete"]);
  });
  it("đã dùng hoặc đã tặng: không có Xóa", () => {
    expect(rowActions({ ...P, usedCount: 1 })).toEqual(["edit", "disable"]);
    expect(rowActions({ ...P, givenCount: 1 })).toEqual(["edit", "disable"]);
  });
  it("đang tắt: Bật lại thay Tắt chương trình", () => {
    expect(rowActions({ ...P, status: "disabled" })).toEqual(["edit", "enable", "delete"]);
  });
  it("đợt do website tạo: không có thao tác nào", () => {
    expect(rowActions({ ...P, kind: "batch", purpose: "birthday" })).toEqual([]);
    expect(rowActions({ ...P, kind: "batch", purpose: "imported" })).toEqual([]);
  });
});

it("lastDay: mốc hết hạn 0 giờ ngày 01/01 nghĩa là dùng được hết 31/12", () => {
  expect(lastDay("2026-12-31T17:00:00Z")).toBe("31/12/2026");
  expect(lastDay("2026-12-31T05:00:00Z")).toBe("31/12/2026");
});
