import { describe, expect, it } from "vitest";
import type { PaymentAccount } from "../../api";
import { canEnable, checkText, connectionLine, validateAccount, validateExpiry, webhookMissing } from "./payRules";

const account = (patch: Partial<PaymentAccount> = {}): PaymentAccount => ({
  id: "a1",
  provider: "sepay",
  bankBin: "970422",
  bankName: "MBBank",
  accountNumber: "0123456789",
  accountName: "HKD ELIMAZ",
  hasApiKey: true,
  hasWebhookKey: true,
  webhookUrl: "/hooks/sepay/gia",
  status: "active",
  version: 1,
  ...patch,
});

describe("validateAccount", () => {
  const good = { bankBin: "970422", accountNumber: "0123456789", accountName: "HKD ELIMAZ" };

  it("đủ thì không lỗi", () => {
    expect(validateAccount(good)).toEqual({});
  });

  it("thiếu ngân hàng, thiếu chủ tài khoản: lỗi đúng ô", () => {
    expect(Object.keys(validateAccount({ ...good, bankBin: "" }))).toEqual(["bankBin"]);
    expect(Object.keys(validateAccount({ ...good, accountName: "  " }))).toEqual(["accountName"]);
  });

  it.each(["", "12345", "1".repeat(20), "0123 456 789", "01234567a9"])("số tài khoản %j không nhận", (n) => {
    expect(Object.keys(validateAccount({ ...good, accountNumber: n }))).toEqual(["accountNumber"]);
  });

  it.each(["123456", "1".repeat(19)])("số tài khoản %j nhận", (n) => {
    expect(validateAccount({ ...good, accountNumber: n })).toEqual({});
  });
});

describe("validateExpiry", () => {
  it.each(["9", "121", "", "abc", "30.5"])("%j phút báo lỗi", (v) => {
    expect(validateExpiry(v)).toBeDefined();
  });

  it.each(["10", "30", "120"])("%j phút nhận", (v) => {
    expect(validateExpiry(v)).toBeUndefined();
  });
});

describe("canEnable", () => {
  it("đủ khóa, đang dùng thì bật được", () => {
    expect(canEnable(account())).toEqual({ ok: true });
  });

  it("lần kiểm gần nhất sai khóa vẫn bật được: máy chủ chỉ xét tài khoản đang dùng và đủ hai khóa", () => {
    expect(canEnable(account({ lastCheckResult: "sepay_credentials" }))).toEqual({ ok: true });
  });

  it.each([
    ["chưa có tài khoản", undefined],
    ["thiếu khóa API", account({ hasApiKey: false })],
    ["thiếu khóa webhook", account({ hasWebhookKey: false })],
    ["tạm dừng", account({ status: "paused" })],
  ])("%s: không bật được, có lý do", (_name, a) => {
    const got = canEnable(a);
    expect(got.ok).toBe(false);
    expect(got.ok ? "" : got.why).not.toBe("");
  });
});

describe("connectionLine", () => {
  const now = new Date("2026-12-30T16:00:00+07:00");

  it("chưa có tài khoản, chưa kiểm, hay khóa bị từ chối: Chưa nối", () => {
    expect(connectionLine(undefined, now)).toBe("Chưa nối");
    expect(connectionLine(account(), now)).toBe("Chưa nối");
    const bad = account({ lastCheckResult: "sepay_credentials", lastWebhookAt: "2026-12-30T07:02:00Z" });
    expect(connectionLine(bad, now)).toBe("Chưa nối");
  });

  it("đã có giao dịch gọi về: ghi giờ Việt Nam", () => {
    const a = account({ lastCheckResult: "ok", lastWebhookAt: "2026-12-30T07:02:00Z" });
    expect(connectionLine(a, now)).toBe("Đã nối, giao dịch gần nhất 14:02 hôm nay");
    expect(webhookMissing(a)).toBe(false);
  });

  it("kiểm đạt mà chưa thấy gọi về", () => {
    const a = account({ lastCheckResult: "ok" });
    expect(connectionLine(a, now)).toBe("Đã nối, chưa thấy SePay gọi về");
    expect(webhookMissing(a)).toBe(true);
  });
});

describe("checkText", () => {
  it("mỗi mã của lần kiểm kết nối một câu", () => {
    expect(checkText(account())).toBeNull();
    expect(checkText(account({ lastCheckResult: "ok" }))).toBe("Đã kết nối");
    expect(checkText(account({ lastCheckResult: "sepay_credentials" }))).toBe("SePay không nhận khóa này");
    expect(checkText(account({ lastCheckResult: "sepay_account_missing" }))).toBe(
      "Khóa đúng nhưng SePay không có tài khoản ngân hàng này",
    );
    expect(checkText(account({ lastCheckResult: "sepay_bank_inactive" }))).toBe(
      "Tài khoản ngân hàng đang mất kết nối bên SePay, vào SePay nối lại tài khoản",
    );
    expect(checkText(account({ lastCheckResult: "sepay_unavailable" }))).toBe(
      "Chưa gọi được SePay, bấm Kiểm tra kết nối lại sau ít phút",
    );
  });
});
