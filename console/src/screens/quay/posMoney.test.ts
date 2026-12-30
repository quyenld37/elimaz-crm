// Luật tiền của hóa đơn bán tại quầy (docs/plan/kenh-ban.md, việc A2).
import { describe, expect, it } from "vitest";
import {
  autoBank,
  billMoney,
  discountAmount,
  lineMoney,
  parsePercent,
  parseQty,
  settle,
  type LineInput,
  type PayInput,
} from "./posMoney";

const line = (over: Partial<LineInput> = {}): LineInput => ({
  qty: "1",
  unitPrice: 409_000,
  discount: "",
  discountKind: "money",
  ...over,
});
const pay = (over: Partial<PayInput> = {}): PayInput => ({
  cashOn: true,
  cash: "",
  bankOn: false,
  bank: null,
  ...over,
});

describe("ô nhập", () => {
  it("số lượng: số nguyên từ 1", () => {
    expect(parseQty("3")).toBe(3);
    expect(parseQty(" 12 ")).toBe(12);
    for (const bad of ["", "0", "-1", "1.5", "1,5", "a", "1234567"]) expect(parseQty(bad), bad).toBeNull();
  });

  it("phần trăm: 0 đến 100, tối đa hai số lẻ, dấu chấm hay phẩy", () => {
    expect(parsePercent("10")).toBe(1000);
    expect(parsePercent("12,5")).toBe(1250);
    expect(parsePercent("12.55")).toBe(1255);
    expect(parsePercent("100")).toBe(10_000);
    expect(parsePercent("0")).toBe(0);
    for (const bad of ["", "100,01", "101", "-5", "5%", "1.234", "abc"]) expect(parsePercent(bad), bad).toBeNull();
  });

  it("chiết khấu: trống là 0; tiền đọc cả 50.000; phần trăm làm tròn xuống đồng", () => {
    expect(discountAmount("money", "", 409_000)).toBe(0);
    expect(discountAmount("money", "50.000", 409_000)).toBe(50_000);
    expect(discountAmount("money", "50000", 409_000)).toBe(50_000);
    expect(discountAmount("money", "5o", 409_000)).toBeNull();
    expect(discountAmount("percent", "10", 409_000)).toBe(40_900);
    // 333 × 12,5% = 41,625 → 41
    expect(discountAmount("percent", "12,5", 333)).toBe(41);
    expect(discountAmount("percent", "100", 409_000)).toBe(409_000);
    expect(discountAmount("percent", "150", 409_000)).toBeNull();
  });
});

describe("lineMoney", () => {
  it("thành tiền = số lượng × giá − chiết khấu", () => {
    expect(lineMoney(line({ qty: "2", discount: "18.000" }))).toEqual({
      qty: 2,
      gross: 818_000,
      discount: 18_000,
      total: 800_000,
    });
    expect(lineMoney(line({ qty: "2", discount: "10", discountKind: "percent" })).total).toBe(736_200);
  });

  it("số lượng sai, chiết khấu sai, chiết khấu vượt tiền hàng", () => {
    expect(lineMoney(line({ unitPrice: Number.NaN })).error).toBe("price");
    expect(lineMoney(line({ unitPrice: -1 })).error).toBe("price");
    expect(lineMoney(line({ qty: "0" })).error).toBe("qty");
    expect(lineMoney(line({ qty: "" })).error).toBe("qty");
    expect(lineMoney(line({ discount: "x" })).error).toBe("discount");
    expect(lineMoney(line({ discount: "409.001" })).error).toBe("discount_exceeds");
    expect(lineMoney(line({ discount: "409.000" }))).toMatchObject({ total: 0 });
    expect(lineMoney(line({ discount: "409.000" })).error).toBeUndefined();
  });

  it("không bán âm: hết hàng và không đủ số đều là lỗi; chưa biết tồn thì để máy chủ kiểm", () => {
    expect(lineMoney(line({ available: 0 })).error).toBe("out_of_stock");
    expect(lineMoney(line({ available: -2 })).error).toBe("out_of_stock");
    expect(lineMoney(line({ qty: "4", available: 3 })).error).toBe("short_stock");
    expect(lineMoney(line({ qty: "3", available: 3 })).error).toBeUndefined();
    expect(lineMoney(line({ qty: "99" })).error).toBeUndefined();
  });
});

describe("billMoney", () => {
  const two = [line({ qty: "2" }), line({ unitPrice: 379_000, discount: "9.000" })];

  it("một món, không giảm gì", () => {
    expect(billMoney({ lines: [line()], discount: "", discountKind: "money", couponDiscount: 0 })).toMatchObject({
      qty: 1,
      goods: 409_000,
      discount: 0,
      coupon: 0,
      total: 409_000,
    });
  });

  it("nhiều món: tổng tiền cộng thành tiền các dòng; chiết khấu hóa đơn rồi tới mã", () => {
    const m = billMoney({ lines: two, discount: "88.000", discountKind: "money", couponDiscount: 50_000 });
    expect(m).toMatchObject({ qty: 3, goods: 1_188_000, discount: 88_000, couponBase: 1_100_000, coupon: 50_000 });
    expect(m.total).toBe(1_050_000);
    expect(m.error).toBeUndefined();
  });

  it("chiết khấu hóa đơn theo phần trăm tính trên tổng tiền sau chiết khấu dòng", () => {
    const m = billMoney({ lines: two, discount: "10", discountKind: "percent", couponDiscount: 0 });
    expect(m.discount).toBe(118_800);
    expect(m.total).toBe(1_069_200);
  });

  it("chiết khấu hóa đơn sai hay vượt tổng tiền: báo lỗi, tổng giữ bằng tổng tiền", () => {
    expect(billMoney({ lines: two, discount: "abc", discountKind: "money", couponDiscount: 0 })).toMatchObject({
      error: "discount",
      total: 1_188_000,
    });
    expect(billMoney({ lines: two, discount: "1.188.001", discountKind: "money", couponDiscount: 0 }).error).toBe(
      "discount_exceeds",
    );
  });

  it("một dòng lỗi thì cả hóa đơn lỗi, không tính chiết khấu hay mã", () => {
    const m = billMoney({
      lines: [line(), line({ qty: "5", available: 1 })],
      discount: "10.000",
      discountKind: "money",
      couponDiscount: 50_000,
    });
    expect(m).toMatchObject({ error: "lines", discount: 0, coupon: 0 });
  });

  it("mã không giảm quá số còn lại; số âm coi là 0", () => {
    const base = { lines: [line()], discount: "400.000", discountKind: "money" as const };
    expect(billMoney({ ...base, couponDiscount: 50_000 })).toMatchObject({ coupon: 9_000, total: 0 });
    expect(billMoney({ ...base, couponDiscount: -1 })).toMatchObject({ coupon: 0, total: 9_000 });
  });

  it("hóa đơn trống: mọi số bằng 0", () => {
    expect(billMoney({ lines: [], discount: "", discountKind: "money", couponDiscount: 0 })).toMatchObject({
      qty: 0,
      goods: 0,
      total: 0,
    });
  });
});

describe("settle", () => {
  it("tiền mặt vừa đủ, đưa thừa, đưa thiếu", () => {
    expect(settle(409_000, pay({ cash: "409.000" }))).toEqual({
      tendered: 409_000,
      cash: 409_000,
      bank: 0,
      change: 0,
      short: 0,
    });
    expect(settle(409_000, pay({ cash: "500.000" }))).toMatchObject({ cash: 409_000, change: 91_000, short: 0 });
    expect(settle(409_000, pay({ cash: "400.000" }))).toMatchObject({ cash: 400_000, change: 0, short: 9_000 });
    expect(settle(409_000, pay())).toMatchObject({ cash: 0, short: 409_000 });
  });

  it("chỉ chuyển khoản, chưa gõ: tự bằng tổng thanh toán", () => {
    expect(settle(409_000, pay({ cashOn: false, bankOn: true }))).toEqual({
      tendered: 0,
      cash: 0,
      bank: 409_000,
      change: 0,
      short: 0,
    });
  });

  it("chia hai hình thức: chuyển khoản tự bằng phần còn lại sau tiền mặt", () => {
    expect(autoBank(409_000, 200_000)).toBe(209_000);
    expect(autoBank(409_000, 500_000)).toBe(0);
    expect(settle(409_000, pay({ cash: "200.000", bankOn: true }))).toMatchObject({
      cash: 200_000,
      bank: 209_000,
      change: 0,
      short: 0,
    });
  });

  it("chia hai hình thức, gõ tay cả hai: thừa tính trên tiền mặt, thiếu thì báo số thiếu", () => {
    expect(settle(409_000, pay({ cash: "200.000", bankOn: true, bank: "300.000" }))).toMatchObject({
      tendered: 200_000,
      cash: 109_000,
      bank: 300_000,
      change: 91_000,
      short: 0,
    });
    expect(settle(409_000, pay({ cash: "100.000", bankOn: true, bank: "300.000" }))).toMatchObject({
      cash: 100_000,
      bank: 300_000,
      short: 9_000,
    });
    // Ô chuyển khoản bị xóa trắng là 0, không tự điền lại.
    expect(settle(409_000, pay({ cash: "100.000", bankOn: true, bank: "" }))).toMatchObject({
      bank: 0,
      short: 309_000,
    });
  });

  it("tiền ghi thu luôn bằng tổng thanh toán khi không thiếu", () => {
    for (const p of [
      pay({ cash: "1.000.000" }),
      pay({ cash: "9.000", bankOn: true }),
      pay({ cash: "500.000", bankOn: true, bank: "400.000" }),
      pay({ cashOn: false, bankOn: true }),
    ]) {
      const s = settle(409_000, p);
      expect(s.short).toBe(0);
      expect(s.cash + s.bank).toBe(409_000);
      expect(s.tendered - s.change).toBe(s.cash);
    }
  });

  it("chuyển khoản quá tổng, số sai, không chọn hình thức nào: lỗi, không lưu", () => {
    expect(settle(409_000, pay({ bankOn: true, bank: "410.000" }))).toMatchObject({ error: "bank_exceeds" });
    expect(settle(409_000, pay({ cash: "4o9" }))).toMatchObject({ error: "cash", short: 409_000 });
    expect(settle(409_000, pay({ bankOn: true, bank: "x" }))).toMatchObject({ error: "bank" });
    expect(settle(409_000, pay({ cashOn: false }))).toMatchObject({ error: "method" });
  });

  it("tắt tiền mặt thì số đã gõ ở ô tiền mặt không tính", () => {
    expect(settle(409_000, pay({ cashOn: false, cash: "500.000", bankOn: true }))).toMatchObject({
      tendered: 0,
      bank: 409_000,
      change: 0,
    });
  });

  it("tổng thanh toán 0 (giảm hết): không cần đưa tiền", () => {
    expect(settle(0, pay())).toMatchObject({ cash: 0, bank: 0, change: 0, short: 0 });
  });
});
