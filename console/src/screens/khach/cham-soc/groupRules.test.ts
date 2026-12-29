import { describe, expect, it } from "vitest";
import {
  conditionText,
  conditionValue,
  conflicting,
  giftCost,
  giftErrors,
  giftInput,
  inGroup,
  percent,
  rowText,
  soldOutAgain,
  type GiftDraft,
} from "./groupRules";

const stats = { orderCount: 3, deliveredCount: 2, returnedCount: 1, totalSpent: 4_500_000, returnRateBp: 3333 };
const gift: GiftDraft = { kind: "percent", value: "10", max: "50.000", min: "", days: "30" };

describe("nhóm khách", () => {
  it("viết điều kiện thành câu", () => {
    expect(
      conditionText([
        { field: "delivered_count", op: "gte", value: 2 },
        { field: "days_since_last_order", op: "lte", value: 90 },
        { field: "total_spent", op: "gte", value: 5_000_000 },
        { field: "return_rate_bp", op: "gte", value: 3000 },
      ]),
    ).toBe("Từ 2 đơn đã nhận, mua trong 90 ngày, tổng chi từ 5.000.000đ, tỷ lệ hoàn từ 30%");
  });

  it("từ 1 và tối đa 1 đơn viết thành đúng 1 đơn", () => {
    expect(
      conditionText([
        { field: "delivered_count", op: "gte", value: 1 },
        { field: "delivered_count", op: "lte", value: 1 },
        { field: "days_since_last_order", op: "lte", value: 30 },
      ]),
    ).toBe("Đúng 1 đơn đã nhận, mua trong 30 ngày");
  });

  it("đổi chữ trong ô thành số gửi máy chủ", () => {
    const at = (field: "total_spent" | "return_rate_bp", text: string) =>
      conditionValue({ key: 1, field, op: "gte", text });
    expect(at("total_spent", "5.000.000")).toBe(5_000_000);
    expect(at("return_rate_bp", "30")).toBe(3000);
    expect(at("return_rate_bp", "101")).toBeUndefined();
    expect(at("total_spent", "")).toBeUndefined();
  });

  it("đổi VIP từ 5 triệu xuống 4 triệu thì khách 4,5 triệu vào nhóm", () => {
    expect(inGroup(stats, [{ field: "total_spent", op: "gte", value: 5_000_000 }])).toBe(false);
    expect(inGroup(stats, [{ field: "total_spent", op: "gte", value: 4_000_000 }])).toBe(true);
  });

  it("khách chưa mua không lọt điều kiện số ngày chưa mua", () => {
    expect(inGroup(stats, [{ field: "days_since_last_order", op: "gte", value: 0 }])).toBe(false);
    expect(inGroup({ ...stats, idleDays: 90 }, [{ field: "days_since_last_order", op: "gte", value: 90 }])).toBe(true);
  });

  it("báo hai điều kiện ngược nhau", () => {
    const from = { field: "order_count", op: "gte", value: 5 } as const;
    expect(conflicting([from, { field: "order_count", op: "lte", value: 2 }])).toBe(true);
    expect(conflicting([from, { field: "order_count", op: "lte", value: 5 }])).toBe(false);
    expect(conflicting([from, { field: "returned_count", op: "lte", value: 2 }])).toBe(false);
  });
});

describe("tặng mã", () => {
  it("giảm theo % phải có mức giảm tối đa", () => {
    expect(giftErrors(gift)).toEqual({});
    expect(giftErrors({ ...gift, max: "" })).toEqual({ max: "Nhập từ 1.000đ" });
    expect(giftErrors({ ...gift, value: "51" })).toEqual({ value: "Nhập từ 1 đến 50%" });
  });

  it("giảm theo tiền thì đơn tối thiểu không thấp hơn số tiền giảm", () => {
    const cash: GiftDraft = { ...gift, kind: "amount", value: "100.000", max: "" };
    expect(giftErrors(cash).min).toBeDefined();
    expect(giftErrors({ ...cash, min: "100.000" })).toEqual({});
  });

  it("tính tiền giảm nhiều nhất", () => {
    expect(giftCost(giftInput(gift), 45)).toBe(2_250_000);
    expect(giftCost(giftInput({ ...gift, kind: "amount", value: "30.000", min: "300.000" }), 45)).toBe(1_350_000);
  });
});

it("ít dữ liệu thì không hiện %", () => {
  expect(percent({ count: 3, of: 19 })).toBeUndefined();
  expect(percent({ count: 0, of: 0 })).toBeUndefined();
  expect(percent({ count: 5, of: 20 })).toBe("25%");
});

it("hàng về rồi lại hết", () => {
  expect(soldOutAgain({ status: "arrived", available: 0 })).toBe(true);
  expect(soldOutAgain({ status: "waiting", available: 0 })).toBe(false);
});

it("chữ của dòng dưới báo cáo", () => {
  expect(rowText({ done: true, contact: "reached", reasonName: "Hài lòng" })).toBe("Gặp được: Hài lòng");
  expect(rowText({ done: true, contact: "no_answer" })).toBe("Không nghe máy");
  expect(rowText({ done: false })).toBe("Quá hạn, chưa làm");
  expect(rowText({ done: true, contact: "reached", lateDays: 2 })).toBe("Trễ 2 ngày");
  expect(rowText({ done: false, lateDays: 0 })).toBe("Trễ trong ngày, chưa làm");
  expect(rowText({ done: true, contact: "reached", rebuyDays: 5 })).toBe("Mua lại sau 5 ngày");
});
