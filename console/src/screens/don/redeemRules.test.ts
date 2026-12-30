import { describe, expect, it } from "vitest";
import { ApiError } from "../../app/errors";
import { earnEstimate, orderPoints, readRedeem, redeemErrorText } from "./redeemRules";

const S = {
  enabled: true,
  earnUnit: 10_000,
  redeemValue: 100,
  minRedeem: 100,
  maxRedeemPct: 20,
  skipDiscounted: false,
  skipRedeemed: false,
  version: 1,
};

describe("ô Tiêu điểm của form đơn", () => {
  it("ô trống hoặc 0: không tiêu, không lỗi", () => {
    expect(readRedeem("", 500_000, 320, 0, S)).toEqual({ points: 0, discount: 0, max: 320, error: null });
    expect(readRedeem("0", 500_000, 320, 0, S).error).toBeNull();
  });

  it("tiêu đúng: tiền giảm = điểm × giá trị điểm", () => {
    expect(readRedeem("320", 500_000, 320, 0, S)).toEqual({ points: 320, discount: 32_000, max: 320, error: null });
    expect(readRedeem("1.000", 500_000, 5000, 0, S).discount).toBe(100_000);
  });

  it("quá số đang có, dưới mức tối thiểu, quá 20% tiền hàng", () => {
    expect(readRedeem("400", 500_000, 320, 0, S).error).toBe("Khách chỉ có 320 điểm");
    expect(readRedeem("50", 500_000, 320, 0, S).error).toBe("Tiêu ít nhất 100 điểm");
    expect(readRedeem("1.001", 500_000, 5000, 0, S).error).toBe("Đơn này tiêu tối đa 1.000 điểm (20% tiền hàng)");
    expect(readRedeem("100", 40_000, 5000, 0, S).error).toContain("chưa tiêu điểm được");
    expect(readRedeem("abc", 500_000, 320, 0, S).error).toBe("Nhập số điểm, ví dụ 200");
  });

  it("sửa đơn: điểm đơn này đã tiêu được tính lại vào số đang có", () => {
    expect(readRedeem("300", 500_000, 20, 300, S)).toMatchObject({ points: 300, error: null, max: 320 });
    expect(readRedeem("321", 500_000, 20, 300, S).error).toBe("Khách chỉ có 320 điểm");
  });
});

describe("điểm được cộng (ước tính)", () => {
  it("theo hệ số hạng, bỏ qua theo hai công tắc", () => {
    const o = { redeemed: 0, discounted: false, multiplierPct: 200 };
    expect(earnEstimate(450_000, o, S)).toBe(90);
    expect(earnEstimate(450_000, o, { ...S, enabled: false })).toBe(0);
    expect(earnEstimate(450_000, { ...o, redeemed: 100 }, { ...S, skipRedeemed: true })).toBe(0);
    expect(earnEstimate(450_000, { ...o, discounted: true }, { ...S, skipDiscounted: true })).toBe(0);
    expect(earnEstimate(450_000, { ...o, redeemed: 100 }, S)).toBe(90);
  });
});

describe("điểm của đơn", () => {
  it("đơn chưa có trường điểm thì là 0", () => {
    expect(orderPoints(undefined)).toEqual({ redeemed: 0, discount: 0, earned: 0 });
    expect(orderPoints({})).toEqual({ redeemed: 0, discount: 0, earned: 0 });
    expect(orderPoints({ pointsRedeemed: 320, pointsDiscount: 32_000, pointsEarned: 83 })).toEqual({
      redeemed: 320,
      discount: 32_000,
      earned: 83,
    });
  });
});

describe("câu của lỗi máy chủ về điểm", () => {
  const over = (maxPoints: number) =>
    redeemErrorText(new ApiError({ status: 422, code: "points_over_limit", details: { maxPoints } }));
  it("tối đa 0 thì báo không tiêu được, không ghi 'tối đa 0 điểm'", () => {
    expect(over(0)).toBe("Đơn này không tiêu điểm được. Xóa số điểm tiêu rồi lưu lại");
    expect(over(1200)).toBe("Đơn này tiêu tối đa 1.200 điểm. Sửa số điểm tiêu rồi lưu lại");
  });
  it("lỗi khác thì null", () => {
    expect(redeemErrorText(new ApiError({ status: 409, code: "version_conflict", details: {} }))).toBeNull();
  });
});
