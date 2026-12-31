import { describe, expect, it } from "vitest";
import type { Payment, PaymentAttempt } from "../../api";
import { attemptMark, bankFloor, countdown, isLiveLink, linkAvailability, minutesLeft, payMark } from "./attemptRules";

const SERVER = "2026-12-30T07:00:00.000Z";
const at = (min: number) => new Date(Date.parse(SERVER) + min * 60_000).toISOString();
const attempt = (patch: Partial<PaymentAttempt> = {}): PaymentAttempt => ({
  id: "l1",
  origin: "web_checkout",
  amount: 450_000,
  transferCode: "ELZ7K2M9",
  qrPayload: "qr",
  bankName: "MBBank",
  accountNumber: "0123456789",
  accountName: "HKD ELIMAZ",
  status: "pending",
  expiresAt: at(24.5),
  serverNow: SERVER,
  version: 1,
  ...patch,
});
/** Máy nhân viên chạy nhanh 10 phút so với máy chủ. */
const FETCHED = Date.parse(at(10));

describe("minutesLeft", () => {
  it("tính theo giờ máy chủ, máy nhân viên lệch 10 phút vẫn đúng", () => {
    expect(minutesLeft(at(24.5), SERVER, FETCHED, FETCHED)).toBe(24);
    expect(minutesLeft(at(24.5), SERVER, FETCHED + 60_000, FETCHED)).toBe(23);
  });
  it("quá hạn thì 0; giờ của màn cũ hơn lúc tải thì không cộng thêm phút", () => {
    expect(minutesLeft(at(-5), SERVER, FETCHED, FETCHED)).toBe(0);
    expect(minutesLeft(at(24.5), SERVER, FETCHED - 30_000, FETCHED)).toBe(24);
  });
});

describe("payMark", () => {
  const mark = (label: "awaiting_payment" | "new" | "confirmed", expiresAt?: string) =>
    payMark({ label }, expiresAt === undefined ? undefined : { expiresAt, serverNow: SERVER }, FETCHED, FETCHED);
  it("nhãn chờ chuyển khoản: khóa, có dòng nhỏ theo giờ máy chủ", () => {
    expect(mark("awaiting_payment", at(24.5))).toEqual({
      note: "Chờ chuyển khoản, còn 24 phút",
      hold: "Chờ khách chuyển khoản",
    });
    expect(mark("awaiting_payment", at(0.9)).note).toBe("Chờ chuyển khoản, sắp hết hạn");
  });
  it("không biết hạn thì vẫn khóa, không bịa số phút", () => {
    expect(mark("awaiting_payment")).toEqual({ note: "Chờ chuyển khoản", hold: "Chờ khách chuyển khoản" });
  });
  it("nhãn khác thì không khóa, không có dòng nhỏ", () => {
    for (const label of ["new", "confirmed"] as const)
      expect(mark(label, at(24.5))).toEqual({ note: null, hold: undefined });
  });
});

describe("attemptMark", () => {
  const mark = (label: "awaiting_payment" | "new", a: PaymentAttempt | null) =>
    attemptMark({ label }, a, FETCHED, FETCHED);
  it("đơn web đang chờ: khóa; đã trả: ghi số tiền, hết khóa", () => {
    expect(mark("awaiting_payment", attempt())).toEqual({
      note: "Chờ chuyển khoản, còn 24 phút",
      hold: "Chờ khách chuyển khoản",
    });
    expect(mark("new", attempt({ status: "paid" }))).toEqual({ note: "Đã chuyển khoản 450.000đ", hold: undefined });
  });
  it("khách trả làm hai lần, trả thừa: ghi tổng tiền chuyển khoản đơn thật sự nhận, không phải số của lượt", () => {
    const paid = attempt({ status: "paid", amount: 330_000 });
    expect(
      attemptMark({ label: "new", prepaid: { bankTransfer: 400_000 } }, paid, FETCHED, FETCHED).note,
    ).toBe("Đã chuyển khoản 400.000đ");
    expect(attemptMark({ label: "new", prepaid: { bankTransfer: 0 } }, paid, FETCHED, FETCHED).note).toBe(
      "Đã chuyển khoản 330.000đ",
    );
  });
  it("link của đơn nhân viên lên không giữ đơn; không có lượt, lượt đã đóng: không có dòng", () => {
    const none = { note: null, hold: undefined };
    expect(mark("new", attempt({ origin: "order_link" }))).toEqual(none);
    expect(mark("new", null)).toEqual(none);
    for (const status of ["expired", "cancelled"] as const) expect(mark("new", attempt({ status }))).toEqual(none);
  });
});

describe("bankFloor", () => {
  const pay = (patch: Partial<Payment>): Payment => ({
    id: "p",
    orderId: "o",
    method: "bank_transfer",
    amount: 100_000,
    receivedAt: SERVER,
    createdAt: SERVER,
    ...patch,
  });
  const staff = { id: "u", name: "Quyên" };
  it("chỉ cộng tiền chuyển khoản do Hệ thống ghi", () => {
    expect(
      bankFloor([
        pay({ amount: 300_000 }),
        pay({ amount: 150_000 }),
        pay({ amount: 70_000, actor: staff }),
        pay({ amount: 50_000, method: "deposit" }),
        pay({ amount: -20_000, method: "refund" }),
      ]),
    ).toBe(450_000);
    expect(bankFloor([])).toBe(0);
  });
});

describe("countdown", () => {
  const left = (sec: number, passed = 0) => countdown(at(sec / 60), SERVER, FETCHED + passed * 1000, FETCHED);
  it("phút và giây theo giờ máy chủ; hết giờ thì ghi Hết hạn", () => {
    expect(left(29 * 60 + 59)).toBe("29:59");
    expect(left(5)).toBe("00:05");
    expect(left(65, 60)).toBe("00:05");
    expect(left(120 * 60)).toBe("120:00");
    expect(left(5, 5)).toBe("Hết hạn");
    expect(left(-1)).toBe("Hết hạn");
  });
});

describe("linkAvailability", () => {
  const order = { label: "new", codAmount: 600_000, tracking: false } as const;
  const on = { orderLinkEnabled: true };
  it("đơn Mới (kể cả đang chờ), Đã xác nhận còn tiền phải thu thì bấm được", () => {
    for (const label of ["new", "awaiting_discount_approval", "awaiting_customer", "confirmed"] as const)
      expect(linkAvailability({ ...order, label }, on)).toEqual({ ok: true });
  });
  it("công tắc tắt thì khóa kèm lý do; không đọc được cài đặt thì để máy chủ trả lời", () => {
    expect(linkAvailability(order, { orderLinkEnabled: false })).toEqual({
      ok: false,
      why: "Chưa bật ở Cài đặt → Thanh toán",
    });
    expect(linkAvailability(order, undefined)).toEqual({ ok: true });
  });
  it("đã trả đủ, đã gửi hãng, đơn trả hàng, trạng thái khác: không hiện, dù công tắc tắt", () => {
    for (const s of [on, { orderLinkEnabled: false }]) {
      expect(linkAvailability({ ...order, codAmount: 0 }, s)).toBeUndefined();
      expect(linkAvailability({ ...order, tracking: true }, s)).toBeUndefined();
      expect(linkAvailability({ ...order, isReturn: true }, s)).toBeUndefined();
      for (const label of ["draft", "out_of_stock", "packed", "sending", "shipping", "delivered", "cancelled"] as const)
        expect(linkAvailability({ ...order, label }, s)).toBeUndefined();
    }
  });
});

describe("isLiveLink", () => {
  it("chỉ link của đơn nhân viên lên, còn chờ và chưa hết giờ", () => {
    const live = (patch: Partial<PaymentAttempt>) => isLiveLink(attempt(patch), FETCHED, FETCHED);
    expect(live({ origin: "order_link" })).toBe(true);
    expect(live({})).toBe(false);
    expect(live({ origin: "order_link", expiresAt: at(0) })).toBe(false);
    expect(live({ origin: "order_link", status: "cancelled" })).toBe(false);
    expect(isLiveLink(null, FETCHED, FETCHED)).toBe(false);
  });
});
