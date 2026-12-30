import { describe, expect, it } from "vitest";
import type { Payment } from "../../api";
import { ApiError, errorMessage } from "../../app/errors";
import {
  attemptNote,
  bankFloor,
  countdown,
  holdReason,
  isLiveLink,
  linkAvailability,
  linkErrorText,
  minutesLeft,
  payErrorText,
  payMark,
} from "./attemptRules";
import type { PayAttempt } from "./pendingApi";

const SERVER = "2026-12-30T07:00:00.000Z";
const at = (min: number) => new Date(Date.parse(SERVER) + min * 60_000).toISOString();
const attempt = (patch: Partial<PayAttempt> = {}): PayAttempt => ({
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

describe("attemptNote", () => {
  const note = (a: PayAttempt | null) => attemptNote(a, FETCHED, FETCHED);
  it("đang chờ, sắp hết hạn, đã trả", () => {
    expect(note(attempt())).toBe("Chờ chuyển khoản, còn 24 phút");
    expect(note(attempt({ expiresAt: at(0.9) }))).toBe("Chờ chuyển khoản, sắp hết hạn");
    expect(note(attempt({ status: "paid" }))).toBe("Đã chuyển khoản 450.000đ");
  });
  it("không có lượt, lượt đã đóng, link của đơn nhân viên: không có dòng chờ", () => {
    expect(note(null)).toBeNull();
    expect(note(attempt({ status: "expired" }))).toBeNull();
    expect(note(attempt({ status: "cancelled" }))).toBeNull();
    expect(note(attempt({ origin: "order_link" }))).toBeNull();
  });
});

describe("holdReason", () => {
  it("chỉ khóa đơn web đang chờ khách chuyển khoản", () => {
    expect(holdReason(attempt())).toBe("Chờ khách chuyển khoản");
    expect(holdReason(attempt({ origin: "order_link" }))).toBeUndefined();
    for (const status of ["paid", "expired", "cancelled"] as const)
      expect(holdReason(attempt({ status }))).toBeUndefined();
    expect(holdReason(null)).toBeUndefined();
  });
});

describe("payMark", () => {
  const read = { fetchedAt: FETCHED, now: FETCHED };
  it("đơn chưa xác nhận mà chưa hỏi xong lượt thì khóa; đơn đã xác nhận thì không", () => {
    expect(payMark({ label: "new" }, { ...read, attempt: undefined, loading: true }).hold).toBe(
      "Đang kiểm tra thanh toán",
    );
    expect(payMark({ label: "confirmed" }, { ...read, attempt: undefined, loading: true }).hold).toBeUndefined();
    expect(payMark({ label: "new" }, { ...read, attempt: null, loading: false })).toEqual({
      note: null,
      hold: undefined,
    });
  });
  it("đơn đang chờ: khóa và có dòng nhỏ", () => {
    expect(payMark({ label: "new" }, { ...read, attempt: attempt(), loading: false })).toEqual({
      note: "Chờ chuyển khoản, còn 24 phút",
      hold: "Chờ khách chuyển khoản",
    });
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

describe("payErrorText", () => {
  const err = (status: number, code: string) => new ApiError({ status, code, details: {} });
  it("hai lỗi riêng có câu riêng, lỗi khác giữ nguyên", () => {
    expect(payErrorText(err(503, "payment_provider_unavailable"))).toBe("Chưa hỏi được ngân hàng, thử lại sau");
    expect(payErrorText(err(409, "payment_just_received"))).toBe("Khách vừa chuyển khoản");
    const other = err(403, "forbidden");
    expect(payErrorText(other)).toBe(other);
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
  it("đơn Mới, Chờ xác nhận, Đã xác nhận còn tiền phải thu thì bấm được", () => {
    for (const label of ["draft", "new", "awaiting_discount_approval", "awaiting_customer", "confirmed"] as const)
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
      for (const label of ["out_of_stock", "packed", "sending", "shipping", "delivered", "cancelled"] as const)
        expect(linkAvailability({ ...order, label }, s)).toBeUndefined();
    }
  });
});

describe("isLiveLink", () => {
  it("chỉ link của đơn nhân viên lên, còn chờ và chưa hết giờ", () => {
    const live = (patch: Partial<PayAttempt>) => isLiveLink(attempt(patch), FETCHED, FETCHED);
    expect(live({ origin: "order_link" })).toBe(true);
    expect(live({})).toBe(false);
    expect(live({ origin: "order_link", expiresAt: at(0) })).toBe(false);
    expect(live({ origin: "order_link", status: "cancelled" })).toBe(false);
    expect(isLiveLink(null, FETCHED, FETCHED)).toBe(false);
  });
});

describe("linkErrorText", () => {
  const err = (status: number, code: string) => new ApiError({ status, code, details: {} });
  it("chưa bật, SePay lỗi, đơn vừa đổi có câu riêng; lỗi khác dùng câu chung", () => {
    expect(linkErrorText(err(409, "payment_link_disabled"))).toBe("Chưa bật ở Cài đặt → Thanh toán");
    expect(linkErrorText(err(503, "payment_provider_unavailable"))).toBe("Chưa tạo được link, thử lại");
    expect(linkErrorText(err(409, "payment_link_unavailable"))).toBe("Đơn không còn tạo được link thanh toán");
    const other = err(403, "forbidden");
    expect(linkErrorText(other)).toBe(errorMessage(other));
  });
});
