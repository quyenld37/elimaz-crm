// Công thức ca làm việc chép của Nhanh, luật kết ca lệch tiền, ca quên kết hôm trước.
import { describe, expect, it } from "vitest";
import { closeCheck, expenseAmount, shiftCash, shiftStale, shiftVariance } from "./shiftMoney";

const sums = { openingCash: 2_000_000, cashSales: 1_500_000, cashRefunds: 389_000, expenses: 35_000 };

describe("shiftCash", () => {
  it("tiền mặt trong ca = tiền mặt − (chi phí + trả hàng tiền mặt); cuối ca = đầu ca + trong ca", () => {
    expect(shiftCash(sums)).toEqual({ inShift: 1_076_000, expected: 3_076_000 });
  });
  it("ca chỉ chi và trả hàng: tiền trong ca âm", () => {
    expect(shiftCash({ openingCash: 500_000, cashSales: 0, cashRefunds: 100_000, expenses: 50_000 })).toEqual({
      inShift: -150_000,
      expected: 350_000,
    });
  });
});

describe("chênh lệch ca và kết ca", () => {
  it("chênh lệch = bàn giao thực tế − cuối ca: âm, dương, bằng 0", () => {
    expect(shiftVariance(3_056_000, 3_076_000)).toBe(-20_000);
    expect(shiftVariance(3_086_000, 3_076_000)).toBe(10_000);
    expect(shiftVariance(3_076_000, 3_076_000)).toBe(0);
  });
  it("khớp tiền thì kết được không cần ghi chú", () => {
    expect(closeCheck(3_076_000, 3_076_000, "")).toEqual({ counted: 3_076_000, variance: 0 });
  });
  it("lệch tiền mà chưa ghi chú thì chặn; có ghi chú thì cho kết", () => {
    expect(closeCheck(3_076_000, 3_056_000, "  ")).toEqual({ counted: 3_056_000, variance: -20_000, error: "note" });
    expect(closeCheck(3_076_000, 3_056_000, "Thối nhầm 20k")).toEqual({ counted: 3_056_000, variance: -20_000 });
  });
  it("chưa gõ hoặc gõ sai tiền bàn giao thì chặn; két trống gõ 0 thì được", () => {
    expect(closeCheck(0, null, "").error).toBe("counted");
    expect(closeCheck(0, null, "x")).toEqual({ counted: null, variance: null, error: "counted" });
    expect(closeCheck(0, 0, "")).toEqual({ counted: 0, variance: 0 });
  });
});

it("chi phí khác phải lớn hơn 0", () => {
  expect(expenseAmount(35_000)).toBe(35_000);
  expect(expenseAmount(0)).toBeNull();
  expect(expenseAmount(null)).toBeNull();
});

describe("shiftStale", () => {
  const now = Date.parse("2026-12-30T02:00:00Z"); // 09:00 ngày 30/12 giờ Việt Nam
  it("ca mở trong ngày (giờ Việt Nam) thì chưa cũ, kể cả mở lúc 0 giờ 5", () => {
    expect(shiftStale("2026-12-29T17:05:00Z", now)).toBe(false);
    expect(shiftStale("2026-12-30T01:00:00Z", now)).toBe(false);
  });
  it("ca mở hôm trước chưa kết thì cũ", () => {
    expect(shiftStale("2026-12-29T16:55:00Z", now)).toBe(true);
    expect(shiftStale("2026-12-28T03:00:00Z", now)).toBe(true);
  });
  it("giờ hỏng thì không chặn", () => {
    expect(shiftStale("", now)).toBe(false);
  });
});
