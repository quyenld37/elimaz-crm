// Luật tiền và tồn của Flash sale: giá flash thấp hơn giá thường, số cái sẽ giữ khi lên lịch, nút theo trạng thái.
import { describe, expect, it } from "vitest";
import { ApiError } from "../../app/errors";
import {
  itemErrors,
  readItem,
  saleErrors,
  saleActions,
  shortagesOf,
  stockShort,
  totalUnits,
  type ItemDraft,
} from "./flashRules";

const draft = (p: Partial<ItemDraft> = {}): ItemDraft => ({
  price: "99.000",
  quantity: "20",
  limit: "1",
  hold: "10",
  ...p,
});

describe("giá flash", () => {
  it("thấp hơn giá thường thì nhận, gửi số nguyên đồng", () => {
    expect(itemErrors(draft(), [199_000])).toEqual({});
    expect(readItem(draft())).toEqual({ salePrice: 99_000, quantity: 20, perCustomerLimit: 1, holdMinutes: 10 });
  });
  it.each(["199.000", "250.000", "0", "", "abc"])("%s: chặn", (price) => {
    expect(itemErrors(draft({ price }), [199_000]).price).toBeDefined();
  });
  it("cả nhóm nhiều giá: phải thấp hơn giá thường thấp nhất", () => {
    expect(itemErrors(draft({ price: "180.000" }), [199_000, 180_000]).price).toContain("180.000");
    expect(itemErrors(draft({ price: "179.000" }), [199_000, 180_000]).price).toBeUndefined();
  });
});

it.each([
  ["quantity", "0"],
  ["quantity", "20001"],
  ["quantity", "1.5"],
  ["limit", "0"],
  ["limit", "11"],
  ["hold", "4"],
  ["hold", "31"],
] as const)("%s = %s: báo lỗi đúng ô", (key, value) => {
  expect(Object.keys(itemErrors(draft({ [key]: value }), [199_000]))).toEqual([key]);
});

it("tổng số cái sẽ giữ khi lên lịch là tổng số suất; món thiếu là món còn ít hơn số suất", () => {
  const items = [
    { quantity: 20, sellable: 50 },
    { quantity: 15, sellable: 15 },
    { quantity: 5, sellable: 3 },
  ];
  expect(totalUnits(items)).toBe(40);
  expect(items.map(stockShort)).toEqual([0, 0, 2]);
});

it("nút theo trạng thái: đang chạy không sửa giá, đã đóng không làm gì", () => {
  expect(saleActions("draft")).toEqual(["edit", "items", "schedule", "delete"]);
  expect(saleActions("scheduled")).toEqual(["slots", "close"]);
  expect(saleActions("open")).toEqual(["slots", "close"]);
  expect(saleActions("closed")).toEqual([]);
});

it("giờ của đợt: đóng sau mở, dài nhất 7 ngày", () => {
  const d = { name: "Tối 20h", fromDay: "2027-01-05", fromTime: "20:00", toDay: "2027-01-05", toTime: "21:00" };
  expect(saleErrors(d)).toEqual({});
  expect(saleErrors({ ...d, toTime: "20:00" }).to).toBeDefined();
  expect(saleErrors({ ...d, toDay: "2027-01-12", toTime: "20:00" }).to).toBeUndefined();
  expect(saleErrors({ ...d, toDay: "2027-01-12", toTime: "20:05" }).to).toContain("7 ngày");
  expect(saleErrors({ ...d, name: " " }).name).toBeDefined();
});

it("bảng thiếu hàng chỉ đọc từ lỗi insufficient_stock đúng dạng", () => {
  const shortages = [{ variantId: "v", sku: "EA27-M", need: 20, sellable: 12 }];
  const err = (code: string, details: Record<string, unknown>) => new ApiError({ status: 409, code, details });
  expect(shortagesOf(err("insufficient_stock", { shortages }))).toEqual(shortages);
  expect(shortagesOf(err("insufficient_stock", { shortages: [{ sku: 1 }] }))).toEqual([]);
  expect(shortagesOf(err("flash_overlap", { shortages }))).toEqual([]);
  expect(shortagesOf(new Error("x"))).toEqual([]);
});
