import { expect, it } from "vitest";
import type { RefundObligation } from "../../api";
import { payBody, payable, totalRemaining } from "./refundAccountRules";

it("ghi nhiều khoản: chỉ tính khoản đang mở còn tiền, tổng là phần còn phải hoàn", () => {
  const row = (id: string, patch: Partial<RefundObligation>): RefundObligation => ({
    id,
    orderId: id,
    source: "order_cancel",
    amount: 200_000,
    paidAmount: 0,
    status: "open",
    createdAt: "2027-01-01T00:00:00Z",
    version: 1,
    ...patch,
  });
  const rows = [row("a", { paidAmount: 50_000 }), row("b", { status: "paid", paidAmount: 200_000 }), row("c", {})];
  expect(payable(rows).map((d) => d.id)).toEqual(["a", "c"]);
  expect(totalRemaining(rows)).toBe(350_000);
});

it("thân ghi đã trả: chuyển khoản gửi kèm mã tài khoản đang thấy, tiền mặt và khoản chưa có tài khoản thì không", () => {
  const d: RefundObligation = {
    id: "d1",
    orderId: "o1",
    source: "order_cancel",
    amount: 200_000,
    paidAmount: 0,
    status: "open",
    createdAt: "2027-01-01T00:00:00Z",
    version: 1,
  };
  const bankAccount = {
    id: "a1",
    bankBin: "970436",
    bankName: "Vietcombank",
    bankLast4: "5678",
    accountHolder: "A",
    savedAt: "2027-01-01T00:00:00Z",
  };
  expect(payBody({ ...d, bankAccount }, 200_000, "Chuyển khoản")).toEqual({
    amount: 200_000,
    reference: "Chuyển khoản",
    method: "transfer",
    bankAccountId: "a1",
  });
  expect(payBody(d, 200_000, "Chuyển khoản")).toEqual({
    amount: 200_000,
    reference: "Chuyển khoản",
    method: "transfer",
  });
  expect(payBody({ ...d, bankAccount }, 50_000, "Tiền mặt")).toEqual({
    amount: 50_000,
    reference: "Tiền mặt",
    method: "cash",
  });
});
