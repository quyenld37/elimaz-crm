import { expect, it } from "vitest";
import type { RefundObligation } from "../../api";
import {
  accountInput,
  accountLabel,
  accountProblems,
  digits,
  payBody,
  payable,
  totalRemaining,
  type AccountDraft,
} from "./refundAccountRules";

const GOOD: AccountDraft = {
  bankText: "Vietcombank",
  bankBin: "970436",
  bankAccount: "190312345678",
  accountHolder: "  nguyễn  thị lan ",
};

it("điền đủ: gửi tên ngắn của ngân hàng, chủ tài khoản viết hoa gọn khoảng trắng", () => {
  expect(accountProblems(GOOD)).toEqual({});
  expect(accountInput(GOOD)).toEqual({
    bankBin: "970436",
    bankName: "Vietcombank",
    bankAccount: "190312345678",
    accountHolder: "NGUYỄN THỊ LAN",
  });
});

it.each([
  ["chưa chọn ngân hàng trong danh sách", { bankBin: "" }, "bankBin"],
  ["mã ngân hàng lạ", { bankBin: "000000" }, "bankBin"],
  ["số tài khoản 5 số", { bankAccount: "12345" }, "bankAccount"],
  ["số tài khoản 20 số", { bankAccount: "12345678901234567890" }, "bankAccount"],
  ["số tài khoản có chữ", { bankAccount: "1903abc123" }, "bankAccount"],
  ["chủ tài khoản trống", { accountHolder: "   " }, "accountHolder"],
  ["chủ tài khoản quá 120 ký tự", { accountHolder: "A".repeat(121) }, "accountHolder"],
] as const)("%s: báo lỗi đúng ô, không gửi", (_, patch, field) => {
  const d = { ...GOOD, ...patch };
  expect(Object.keys(accountProblems(d))).toEqual([field]);
  expect(accountInput(d)).toBeNull();
});

it("số tài khoản 6 và 19 số đều nhận; dán số có dấu cách, chấm, gạch vẫn ra số", () => {
  expect(accountProblems({ ...GOOD, bankAccount: "123456" })).toEqual({});
  expect(accountProblems({ ...GOOD, bankAccount: "1234567890123456789" })).toEqual({});
  expect(digits("1903 1234-56.78")).toBe("190312345678");
});

it("tên chủ tài khoản khác tên khách vẫn lưu được (tài khoản người thân)", () => {
  expect(accountInput({ ...GOOD, accountHolder: "tran van binh" })?.accountHolder).toBe("TRAN VAN BINH");
});

it("nhãn tài khoản: tên ngắn theo mã ngân hàng, mã lạ dùng tên máy chủ lưu", () => {
  const a = {
    id: "a1",
    bankBin: "970436",
    bankName: "VCB cũ",
    bankLast4: "5678",
    accountHolder: "A",
    savedAt: "2027-01-01T00:00:00Z",
  };
  expect(accountLabel(a)).toBe("Vietcombank ••••5678");
  expect(accountLabel({ ...a, bankBin: "000000" })).toBe("VCB cũ ••••5678");
});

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
