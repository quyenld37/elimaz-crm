// Hàm thuần của ô nhập (Task 567): tiền, SĐT, bỏ dấu tiếng Việt, khoảng ngày giờ Việt Nam.
import { describe, expect, it } from "vitest";
import {
  foldVN,
  formatPercentBp,
  formatPhone,
  groupDigits,
  isPasteableMoney,
  normalizePhone,
  parseMoneyInput,
  phoneError,
  rangePreset,
  vnLocalToIso,
} from "./fieldFormat";

describe("tiền", () => {
  it("nhóm ba chữ số bằng dấu chấm", () => {
    expect(groupDigits(0)).toBe("0");
    expect(groupDigits(999)).toBe("999");
    expect(groupDigits(350000)).toBe("350.000");
    expect(groupDigits(1800000)).toBe("1.800.000");
  });
  it("nhận số liền hoặc kiểu 1.800.000; trống là null", () => {
    expect(parseMoneyInput("350.000")).toEqual({ value: 350000 });
    expect(parseMoneyInput("1800000")).toEqual({ value: 1800000 });
    expect(parseMoneyInput("")).toEqual({ value: null });
    expect(parseMoneyInput("abc")).toEqual({ value: null });
  });
  it("sửa kiểu nào cũng nhận: gõ thêm, xóa nhiều ký tự, bôi đen rồi thay, chữ lạ và dấu trừ bị bỏ", () => {
    expect(parseMoneyInput("350.0001")).toEqual({ value: 3500001 });
    expect(parseMoneyInput("1.5.000")).toEqual({ value: 15000 });
    expect(parseMoneyInput("1.8")).toEqual({ value: 18 });
    expect(parseMoneyInput("350.00012")).toEqual({ value: 35000012 });
    expect(parseMoneyInput("-5x")).toEqual({ value: 5 });
  });
  it("dấu phẩy (thập phân) bị từ chối", () => {
    expect(parseMoneyInput("1.800.000,50")).toBeUndefined();
    expect(parseMoneyInput("1,5")).toBeUndefined();
  });
  it("chữ dán chỉ nhận kiểu 1800000 hoặc 1.800.000; thập phân và kiểu lạ bị chặn", () => {
    expect(isPasteableMoney("1.800.000")).toBe(true);
    expect(isPasteableMoney("1800000")).toBe(true);
    expect(isPasteableMoney(" 350000 ")).toBe(true);
    expect(isPasteableMoney("1800000.50")).toBe(false);
    expect(isPasteableMoney("1,5")).toBe(false);
    expect(isPasteableMoney("1.5")).toBe(false);
    expect(isPasteableMoney("12.34.567")).toBe(false);
    expect(isPasteableMoney("")).toBe(false);
  });
  it("0 đầu bị bỏ; quá 15 chữ số bị từ chối (không vượt số nguyên an toàn)", () => {
    expect(parseMoneyInput("0035")).toEqual({ value: 35 });
    expect(parseMoneyInput("999999999999999")).toEqual({ value: 999999999999999 });
    expect(parseMoneyInput("1000000000000000")).toBeUndefined();
  });
});

describe("số điện thoại", () => {
  it("bỏ dấu cách, chấm, gạch; +84 và 84 thành 0", () => {
    expect(normalizePhone("0912 345 678")).toBe("0912345678");
    expect(normalizePhone("0912.345.678")).toBe("0912345678");
    expect(normalizePhone("+84 912 345 678")).toBe("0912345678");
    expect(normalizePhone("84912345678")).toBe("0912345678");
    expect(normalizePhone("091-234-5678")).toBe("0912345678");
  });
  it("hiện nhóm 4-3-3", () => {
    expect(formatPhone("0912345678")).toBe("0912 345 678");
    expect(formatPhone("0912")).toBe("0912");
    expect(formatPhone("")).toBe("");
  });
  it("lỗi: sai số chữ số hoặc không bắt đầu bằng 0; trống thì không lỗi", () => {
    expect(phoneError("0912345678")).toBeUndefined();
    expect(phoneError("")).toBeUndefined();
    expect(phoneError("091234")).toMatch(/10 số/u);
    expect(phoneError("1912345678")).toMatch(/bắt đầu bằng 0/u);
  });
});

describe("bỏ dấu", () => {
  it("không phân biệt hoa thường, dấu, đ", () => {
    expect(foldVN("Xưởng Lụa Vạn Phúc")).toBe("xuong lua van phuc");
    expect(foldVN("Đầm")).toBe("dam");
  });
});

describe("khoảng ngày giờ Việt Nam", () => {
  it("đổi sang ISO có +07:00; đầu khoảng :00, cuối khoảng :59.999", () => {
    expect(vnLocalToIso("2026-11-01T00:00")).toBe("2026-11-01T00:00:00+07:00");
    expect(vnLocalToIso("2026-11-30T23:59", true)).toBe("2026-11-30T23:59:59.999+07:00");
    expect(vnLocalToIso("")).toBeUndefined();
  });
  it("Hôm nay, 7 ngày, Tháng này tính theo giờ VN dù máy ở múi nào (17:30 UTC = 00:30 ngày sau ở VN)", () => {
    const now = new Date("2026-11-29T17:30:00Z");
    expect(rangePreset("today", now)).toEqual({ from: "2026-11-30T00:00", to: "2026-11-30T23:59" });
    expect(rangePreset("7d", now)).toEqual({ from: "2026-11-24T00:00", to: "2026-11-30T23:59" });
    expect(rangePreset("month", now)).toEqual({ from: "2026-11-01T00:00", to: "2026-11-30T23:59" });
  });
  it("tháng 2 năm nhuận và qua đầu tháng", () => {
    expect(rangePreset("month", new Date("2028-02-10T05:00:00Z")).to).toBe("2028-02-29T23:59");
    expect(rangePreset("7d", new Date("2026-12-03T05:00:00Z")).from).toBe("2026-11-27T00:00");
  });
});

describe("formatPercentBp (Task 646: tỷ lệ máy chủ trả theo phần vạn, đã làm tròn xuống)", () => {
  it.each([
    [1818, "18,18%"],
    [0, "0%"],
    [4000, "40%"],
    [455, "4,55%"],
    [1250, "12,5%"],
    [6666, "66,66%"],
    [5, "0,05%"],
    [10000, "100%"],
  ])("%d → %s", (bp, text) => {
    expect(formatPercentBp(bp)).toBe(text);
  });
});
