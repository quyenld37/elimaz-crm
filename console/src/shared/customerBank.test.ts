import { expect, it } from "vitest";
import { accountInput, accountLabel, accountProblems, digits, type AccountDraft } from "./customerBank";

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
