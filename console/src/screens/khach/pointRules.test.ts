import { describe, expect, it } from "vitest";
import { loyaltyOf } from "../../shared/loyalty";
import { readAdjust, reasonText, shortText, signed } from "./pointRules";

describe("Sổ điểm", () => {
  it("tên lý do theo plan", () => {
    expect(reasonText({ kind: "earn", points: 90 })).toBe("Đơn giao thành công");
    expect(reasonText({ kind: "redeem", points: -100 })).toBe("Tiêu điểm");
    expect(reasonText({ kind: "earn_reversal", points: -30, cause: "returned" })).toBe("Trả hàng");
    expect(reasonText({ kind: "earn_reversal", points: -90, cause: "carrier_return" })).toBe("Đơn hoàn");
    expect(reasonText({ kind: "redeem_release", points: 100 })).toBe("Hủy đơn trả điểm");
    expect(reasonText({ kind: "adjust", points: 200 })).toBe("Tặng tay");
    expect(reasonText({ kind: "adjust", points: -50 })).toBe("Trừ tay");
  });

  it("số có dấu; phần trừ không đủ ghi thành dòng phụ", () => {
    expect(signed(1200)).toBe("+1.200");
    expect(signed(-90)).toBe("−90");
    expect(shortText({ shortfall: 0 })).toBeNull();
    expect(shortText({ shortfall: 50 })).toBe("Còn thiếu 50 điểm, số dư về 0");
  });
});

describe("Tặng/trừ điểm", () => {
  it("tặng: ra số dương và số dư sau khi lưu", () => {
    expect(readAdjust({ give: true, points: "200", reason: "khách quen" }, 320)).toEqual({
      points: 200,
      after: 520,
      errors: {},
    });
  });

  it("trừ về đúng 0 được; trừ quá số đang có thì chặn", () => {
    expect(readAdjust({ give: false, points: "320", reason: "nhập nhầm" }, 320).points).toBe(-320);
    expect(readAdjust({ give: false, points: "320", reason: "nhập nhầm" }, 320).after).toBe(0);
    const over = readAdjust({ give: false, points: "321", reason: "nhập nhầm" }, 320);
    expect(over.points).toBeNull();
    expect(over.after).toBeNull();
    expect(over.errors.points).toBe("Khách chỉ có 320 điểm");
  });

  it("thiếu lý do, số 0, số quá lớn", () => {
    expect(readAdjust({ give: true, points: "200", reason: "  " }, 0).errors.reason).toBeDefined();
    expect(readAdjust({ give: true, points: "0", reason: "x" }, 0).errors.points).toBe("Nhập số điểm lớn hơn 0");
    expect(readAdjust({ give: true, points: "100.001", reason: "x" }, 0).errors.points).toBe(
      "Số quá lớn, kiểm tra lại",
    );
    expect(readAdjust({ give: true, points: "100.000", reason: "x" }, 0).points).toBe(100_000);
  });
});

describe("đọc điểm, hạng trên khách", () => {
  it("máy chủ chưa trả trường nào: 0 điểm, chưa có hạng", () => {
    expect(loyaltyOf({ id: "x" })).toEqual({
      points: 0,
      level: null,
      spent12m: 0,
      spentToNextLevel: null,
      nextLevelName: null,
    });
  });

  it("đủ trường", () => {
    const c = {
      points: 320,
      level: { id: "l3", name: "Vàng", position: 3, multiplierPct: 200 },
      spent12m: 8_750_000,
      spentToNextLevel: 1_250_000,
      nextLevelName: "Kim cương",
    };
    expect(loyaltyOf(c)).toEqual(c);
  });
});
