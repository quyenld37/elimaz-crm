// Luật của tab Cần xử lý: đụng tiền và quyền nên có test.
import { describe, expect, it } from "vitest";
import { ApiError } from "../../app/errors";
import { PERM } from "../../shared/khung";
import type { BankTxn, ReviewReason } from "./txnApi";
import {
  ackText,
  actionsFor,
  attachOutcome,
  isStale,
  moneyAfter,
  orderPaid,
  paidLaterWhy,
  refundDoneText,
  restoreErrorText,
  restoreMoney,
  reviewErrorText,
  reviewLink,
  validateNote,
} from "./reviewRules";

const txn = (patch: Partial<BankTxn> = {}): BankTxn => ({
  id: "t1",
  orderId: "o1",
  amount: 450_000,
  state: "review",
  reviewReason: "underpaid",
  version: 1,
  ...patch,
});
const all = () => true;
const without = (p: string) => (x: string) => x !== p;
const texts = (t: BankTxn, can: (p: string) => boolean) => actionsFor(t, can).map((a) => a.text);
const fail = (code: string, details: Record<string, unknown> = {}) => new ApiError({ status: 409, code, details });

describe("nút theo lý do", () => {
  it.each<[ReviewReason, string[]]>([
    ["order_cancelled", ["Khôi phục đơn", "Hoàn tiền khách"]],
    ["underpaid", ["Chờ khách chuyển thêm", "Chuyển phần còn lại sang COD", "Hoàn tiền khách và hủy đơn"]],
    ["overpaid", ["Xem khoản phải hoàn"]],
    ["unmatched", ["Gắn vào đơn", "Đã hoàn tay", "Không phải tiền đơn hàng"]],
    ["order_shipped", ["Hoàn tiền khách"]],
    // Trả theo mã cũ: tiền đã vào đơn, chỉ đóng dòng. Nghi trùng: tiền chưa ghi, hai lựa chọn.
    ["old_code", ["Đã xem, đóng dòng"]],
    ["possible_duplicate", ["Là khoản trùng, bỏ qua", "Là khoản riêng, ghi vào đơn"]],
  ])("%s", (reviewReason, want) => {
    expect(texts(txn({ reviewReason }), all)).toEqual(want);
    expect(texts(txn({ reviewReason }), without(PERM.paymentRecord))).toEqual([]);
    expect(texts(txn({ reviewReason, state: "resolved" }), all)).toEqual([]);
  });
  it("tiền về lúc đơn hủy, đơn đã được mở lại ở màn đơn: chỉ còn đóng dòng", () => {
    expect(texts(txn({ reviewReason: "order_cancelled", orderCancelled: false }), all)).toEqual(["Đã xem, đóng dòng"]);
    expect(texts(txn({ reviewReason: "order_cancelled", orderCancelled: true }), all)).toEqual([
      "Khôi phục đơn",
      "Hoàn tiền khách",
    ]);
  });
  it("hộp Đã xem, đóng dòng: tiền đã hoàn cho khách trước khi đơn mở lại thì không nói tiền đã nằm trong đơn", () => {
    const inOrder = "Tiền này đã nằm trong đơn từ lúc về, bấm xong tiền của đơn không đổi";
    expect(ackText({ reviewReason: "old_code" })).toEqual({
      why: "Khách chuyển theo mã chuyển khoản đã được thay bằng mã mới",
      money: inOrder,
    });
    expect(ackText({ reviewReason: "order_cancelled" })).toEqual({
      why: "Tiền về lúc đơn đã hủy, sau đó đơn được mở lại",
      money: inOrder,
    });
    expect(ackText({ reviewReason: "order_cancelled", refundedBeforeReopen: true })).toEqual({
      why: "Tiền về lúc đơn đã hủy, shop đã hoàn lại cho khách, sau đó đơn được mở lại",
      money: "Tiền này đã hoàn cho khách, đơn không nhận khoản này. Bấm xong tiền của đơn không đổi",
    });
  });
  it("hủy đơn cần quyền hủy, gắn vào đơn cần quyền xem đơn", () => {
    expect(texts(txn(), without(PERM.orderCancel))).toEqual(["Chờ khách chuyển thêm", "Chuyển phần còn lại sang COD"]);
    expect(texts(txn({ reviewReason: "unmatched" }), without(PERM.orderRead))).toEqual([
      "Đã hoàn tay",
      "Không phải tiền đơn hàng",
    ]);
  });
});

it("ghi chú bắt buộc 5 đến 300 ký tự, chỉ với hai cách đóng tay", () => {
  for (const r of ["refunded_manually", "not_order_money"] as const) {
    for (const bad of ["", "    ", "abcd", " abcd ", "a".repeat(301)]) expect(validateNote(r, bad)).toBeDefined();
    for (const good of ["abcde", "a".repeat(300)]) expect(validateNote(r, good)).toBeUndefined();
  }
  expect(validateNote("refund_opened", "")).toBeUndefined();
  expect(validateNote("waiting_more", "")).toBeUndefined();
});

it("tiền của đơn sau khi nhận thêm: đủ, thiếu, thừa", () => {
  expect(moneyAfter({ grandTotal: 450_000 }, 450_000)).toEqual({ kind: "full", cod: 0, excess: 0 });
  expect(moneyAfter({ grandTotal: 500_000, prepaidTotal: 20_000 }, 450_000)).toEqual({
    kind: "short",
    cod: 30_000,
    excess: 0,
  });
  expect(moneyAfter({ grandTotal: 500_000, prepaidTotal: 100_000 }, 450_000)).toEqual({
    kind: "over",
    cod: 0,
    excess: 50_000,
  });
});

describe("gắn vào đơn thì ra sao", () => {
  const o = { grandTotal: 450_000, label: "new" as const };
  it("đơn đang mở: theo số tiền", () => {
    expect([450_000, 400_000, 500_000].map((n) => attachOutcome(o, n))).toEqual(["full", "short", "over"]);
  });
  it("đơn đã trả đủ thì chặn, kể cả đã gửi hãng", () => {
    expect(attachOutcome({ ...o, prepaidTotal: 450_000 }, 1)).toBe("paid");
    expect(attachOutcome({ ...o, prepaidTotal: 450_000, currentShipmentId: "s" }, 1)).toBe("paid");
  });
  it("đơn đã hủy, đã gửi hãng: vẫn phải xử lý tiếp", () => {
    expect(attachOutcome({ ...o, label: "cancelled" }, 450_000)).toBe("cancelled");
    expect(attachOutcome({ ...o, currentShipmentId: "s" }, 450_000)).toBe("shipped");
  });
});

it("chuyển thiếu rồi đơn đã hủy: khôi phục đơn hoặc hoàn tiền", () => {
  const dead = txn({ orderCancelled: true });
  expect(texts(dead, all)).toEqual(["Khôi phục đơn", "Hoàn tiền khách"]);
  expect(texts(dead, without(PERM.orderRead))).toEqual(["Hoàn tiền khách"]);
  expect(texts(dead, without(PERM.paymentRecord))).toEqual([]);
});

describe("tiền của đơn khi khôi phục", () => {
  it("chuyển thiếu: tiền đã ghi vào đơn rồi, không cộng lần nữa; phần thiếu thành thu hộ", () => {
    const t = txn({ amount: 600_000, orderCancelled: true });
    expect(restoreMoney({ grandTotal: 620_000, prepaidTotal: 600_000 }, t)).toEqual({
      received: 600_000,
      cod: 20_000,
      excess: 0,
    });
  });
  it("tiền về sau khi hủy: cộng giao dịch vào đơn", () => {
    const t = txn({ reviewReason: "order_cancelled" });
    expect(restoreMoney({ grandTotal: 500_000 }, t)).toEqual({ received: 450_000, cod: 50_000, excess: 0 });
    expect(restoreMoney({ grandTotal: 400_000 }, t)).toEqual({ received: 450_000, cod: 0, excess: 50_000 });
  });
});

it("khoản đã ghi trả trước đó: báo đã đóng giao dịch, không phải mở khoản hoàn", () => {
  expect(refundDoneText(txn({ state: "resolved", resolution: "refunded" }))).toBe(
    "Khoản này đã hoàn trước đó, giao dịch đã được đóng.",
  );
  expect(refundDoneText(txn({ state: "resolved", resolution: "excess_refunded" }))).not.toBeNull();
  expect(refundDoneText(txn({ state: "resolved", resolution: "refund_opened" }))).toBeNull();
});

describe("câu lỗi", () => {
  const items = [{ variantId: "v1", name: "Áo X size M" }];
  it("khôi phục khi hết hàng gọi đúng tên món", () => {
    const e = fail("out_of_stock", { variantId: "v1", available: 0 });
    expect(restoreErrorText(e, items)).toBe("Không đủ hàng: Áo X size M còn 0");
    expect(restoreErrorText(fail("insufficient_stock", { variantId: "la", available: 2 }), items)).toBe(
      "Không đủ hàng: một sản phẩm còn 2",
    );
    expect(restoreErrorText(fail("version_conflict"), items)).toBeNull();
    expect(restoreErrorText(new Error("x"), items)).toBeNull();
  });
  it("hết nhiều món: kể đủ từng món", () => {
    const e = fail("out_of_stock", {
      items: [
        { variantId: "v1", available: 0 },
        { variantId: "v2", available: 1 },
      ],
    });
    expect(restoreErrorText(e, [...items, { variantId: "v2", name: "Quần Y" }])).toBe(
      "Không đủ hàng: Áo X size M còn 0; Quần Y còn 1",
    );
  });
  it("người khác vừa xử lý, đơn đã trả đủ có câu riêng", () => {
    expect(reviewErrorText(fail("version_conflict"))).toBe("Người khác vừa xử lý giao dịch này. Tải lại để xem.");
    expect(reviewErrorText(fail("order_already_paid"))).toBe("Đơn đã trả đủ, không gắn thêm được");
  });
  it("dòng chuyển thiếu mà đơn đã thu đủ: câu riêng, coi như dòng đã cũ để tải lại", () => {
    const paid = fail("order_already_paid");
    const text = "Đơn đã thu đủ tiền, giao dịch này không còn cần xử lý. Tải lại để xem.";
    expect(reviewErrorText(paid, "underpaid")).toBe(text);
    expect(paidLaterWhy(paid)).toBe(text);
    expect(paidLaterWhy(fail("refund_not_open"))).toBeNull();
    expect(isStale(paid, "underpaid")).toBe(true);
    expect(isStale(paid, "unmatched")).toBe(false);
    expect(isStale(fail("version_conflict"), "unmatched")).toBe(true);
    expect(isStale(fail("refund_not_open"), "underpaid")).toBe(false);
    expect(orderPaid({ grandTotal: 359000, prepaidTotal: 359000, label: "new" })).toBe(true);
    expect(orderPaid({ grandTotal: 359000, prepaidTotal: 100000, label: "new" })).toBe(false);
    expect(orderPaid({ grandTotal: 359000, prepaidTotal: 359000, label: "cancelled" })).toBe(false);
  });
});

it("link từ chi tiết đơn: đúng tab, đúng đơn, đủ rộng để thấy giao dịch cũ", () => {
  const url = new URL(reviewLink("DH1", "2026-10-05T18:30:00Z", "2026-12-30"), "http://x");
  expect(url.pathname).toBe("/don/xac-nhan-thanh-toan");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    nhom: "can-xu-ly",
    ma: "DH1",
    ky: "custom",
    tu: "2026-10-06",
    den: "2026-12-30",
  });
});
