import { describe, expect, it } from "vitest";
import type { RefundObligation } from "../../api";
import { DEBT_REASON, payProblem, remaining, waiveText } from "./refundRules";

const debt = (p: Partial<RefundObligation>): RefundObligation => ({
  id: "k1",
  orderId: "d1",
  source: "order_excess",
  amount: 200_000,
  paidAmount: 0,
  status: "open",
  createdAt: "2026-12-28T02:00:00Z",
  version: 1,
  ...p,
});

describe("DEBT_REASON", () => {
  it("câu theo nguồn của khoản: tiền thừa không bị ghi là đơn giảm tiền hay giao hỏng", () => {
    expect(DEBT_REASON.order_excess).toBe("Khách đã trả nhiều hơn số tiền đơn cần thu");
    expect(DEBT_REASON.order_cancel).toBe("Đơn đã hủy, khách đã trả trước");
    expect(new Set(Object.values(DEBT_REASON)).size).toBe(Object.keys(DEBT_REASON).length);
  });
});

describe("remaining", () => {
  it("chỉ khoản đang mở mới còn phải hoàn, trừ phần đã trả", () => {
    expect(remaining(debt({}))).toBe(200_000);
    expect(remaining(debt({ paidAmount: 150_000 }))).toBe(50_000);
    expect(remaining(debt({ status: "paid", paidAmount: 200_000 }))).toBe(0);
    expect(remaining(debt({ status: "waived", paidAmount: 170_000 }))).toBe(0);
  });
});

describe("payProblem", () => {
  it("trả được một phần, không trả quá số còn phải hoàn", () => {
    const d = debt({ paidAmount: 30_000 });
    expect(payProblem(d, 170_000)).toBeUndefined();
    expect(payProblem(d, 100_000)).toBeUndefined();
    expect(payProblem(d, 170_001)).toBe("Nhiều hơn số cần hoàn");
    expect(payProblem(d, 0)).toBe("Nhập số tiền đã trả");
  });
});

describe("waiveText", () => {
  it("lý do của máy đổi sang chữ, lý do người gõ giữ nguyên", () => {
    expect(waiveText("no_longer_due")).toBe("Đơn đổi giá, không còn phải hoàn");
    expect(waiveText("order_reopened")).toBe("Đơn đã mở lại");
    expect(waiveText("Khách cho shop")).toBe("Khách cho shop");
    expect(waiveText(undefined)).toBe("");
  });
});
