import { describe, expect, it } from "vitest";
import { earnPoints, maxRedeemPoints, multiplierText, type CustomerLevel } from "../../shared/loyalty";
import { exampleText, readSettings, settingsDraft } from "./loyaltyRules";
import { byRank, levelDraft, maxSpentOf, parseMultiplier, readLevel } from "./levelRules";

const SAVED = {
  enabled: true,
  earnUnit: 10_000,
  redeemValue: 100,
  minRedeem: 100,
  maxRedeemPct: 20,
  skipDiscounted: false,
  skipRedeemed: false,
  version: 1,
};
const level = (position: number, name: string, minSpent: number, multiplierPct: number): CustomerLevel => ({
  id: String(position),
  position,
  name,
  minSpent,
  multiplierPct,
  customers: 0,
  version: 1,
});
const LOW = level(1, "Phổ thông", 0, 100);
const BAC = level(2, "Bạc", 2_000_000, 150);
const TOP = level(5, "Private", 20_000_000, 300);
const LEVELS = [LOW, BAC, level(3, "Vàng", 5_000_000, 200), level(4, "Kim cương", 10_000_000, 250), TOP];

describe("phép tính điểm (mục Cách tính của plan)", () => {
  it("điểm cộng làm tròn xuống một lần ở cuối", () => {
    expect(earnPoints(450_000, 10_000, 200)).toBe(90);
    expect(earnPoints(450_000, 10_000, 150)).toBe(67);
    expect(earnPoints(9_999, 10_000, 100)).toBe(0);
    expect(earnPoints(0, 10_000, 300)).toBe(0);
  });

  it("tiêu tối đa: không quá số đang có, không quá 20% tiền hàng, dưới 100 điểm thì không tiêu được", () => {
    expect(maxRedeemPoints(500_000, 5000, SAVED)).toBe(1000);
    expect(maxRedeemPoints(500_000, 320, SAVED)).toBe(320);
    expect(maxRedeemPoints(500_000, 99, SAVED)).toBe(0);
    expect(maxRedeemPoints(40_000, 5000, SAVED)).toBe(0);
    expect(maxRedeemPoints(50_000, 5000, SAVED)).toBe(100);
  });

  it("hệ số viết kiểu Việt", () => {
    expect(multiplierText(100)).toBe("×1");
    expect(multiplierText(250)).toBe("×2,5");
  });
});

describe("form Cài đặt tích điểm", () => {
  it("số đã lưu đọc lại đúng, dòng ví dụ theo số đang gõ", () => {
    const { fields, errors } = readSettings(settingsDraft(SAVED));
    expect(errors).toEqual({});
    expect(fields).toEqual({ ...SAVED, version: undefined });
    expect(exampleText({ earnUnit: 10_000, redeemValue: 100 })).toBe(
      "Ví dụ: đơn 450.000đ, khách hạng Vàng (×2) được 90 điểm, đáng 9.000đ.",
    );
    expect(exampleText({ earnUnit: 20_000, redeemValue: 200 })).toContain("được 45 điểm, đáng 9.000đ");
  });

  it("tỷ lệ bằng 0 hoặc trống, tiêu tối đa ngoài 1–100", () => {
    const d = { ...settingsDraft(SAVED), earnUnit: "0", redeemValue: "", maxRedeemPct: "101" };
    const { fields, errors } = readSettings(d);
    expect(fields).toBeNull();
    expect(errors.earnUnit).toBe("Nhập số lớn hơn 0");
    expect(errors.redeemValue).toBe("Nhập số lớn hơn 0");
    expect(errors.maxRedeemPct).toBe("Nhập từ 1 đến 100");
    expect(readSettings({ ...settingsDraft(SAVED), earnUnit: "500" }).errors.earnUnit).toBe("Nhập từ 1.000 trở lên");
  });
});

describe("bảng Cấp độ khách hàng", () => {
  it("xếp từ hạng cao xuống; Lớn nhất suy từ hạng trên", () => {
    expect(byRank(LEVELS).map((l) => l.name)).toEqual(["Private", "Kim cương", "Vàng", "Bạc", "Phổ thông"]);
    expect(maxSpentOf(LEVELS, BAC)).toBe(4_999_999);
    expect(maxSpentOf(LEVELS, TOP)).toBeNull();
  });

  it("hệ số gõ 1,5 hay 1.5", () => {
    expect(parseMultiplier("1,5")).toBe(150);
    expect(parseMultiplier("2.25")).toBe(225);
    expect(parseMultiplier("3")).toBe(300);
    expect(parseMultiplier("1,555")).toBeNull();
    expect(parseMultiplier("x2")).toBeNull();
  });

  it("chỉ gửi ô đã đổi; mức phải nằm giữa hạng dưới và hạng trên; hệ số 1 đến 10", () => {
    const bac = BAC;
    expect(readLevel(levelDraft(bac), bac, LEVELS).patch).toEqual({});
    expect(readLevel({ ...levelDraft(bac), minSpent: "3.000.000" }, bac, LEVELS).patch).toEqual({
      minSpent: 3_000_000,
    });
    expect(readLevel({ ...levelDraft(bac), minSpent: "5.000.000" }, bac, LEVELS).errors.minSpent).toBe(
      "Phải thấp hơn hạng Vàng (5.000.000đ)",
    );
    expect(readLevel({ ...levelDraft(bac), minSpent: "0" }, bac, LEVELS).errors.minSpent).toBe(
      "Phải cao hơn hạng Phổ thông (0đ)",
    );
    expect(readLevel({ ...levelDraft(bac), multiplier: "11" }, bac, LEVELS).errors.multiplier).toBeDefined();
    expect(readLevel({ ...levelDraft(bac), multiplier: "0,5" }, bac, LEVELS).errors.multiplier).toBeDefined();
  });

  it("hạng thấp nhất luôn bắt đầu từ 0", () => {
    const low = LOW;
    expect(readLevel({ ...levelDraft(low), minSpent: "abc" }, low, LEVELS).patch).toEqual({});
  });
});
