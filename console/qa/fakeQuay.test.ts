// Bán tại quầy giả: chưa mở ca thì từ chối, không bán âm, cùng khóa chỉ ghi một hóa đơn.
import { expect, it } from "vitest";
import { quayVariant } from "./fakeDon.ts";
import { SALES, quayGia } from "./fakeQuay.ts";
import { uuid } from "./reply.ts";

const url = (p: string) => new URL(`http://gia/api/v1${p}`);
const VID = "0195f3b2-0022-7000-8000-000000000000";
const sale = (qty: number, note = "") => {
  const price = quayVariant(VID)?.price ?? 0;
  return {
    lines: [{ variantId: VID, qty, unitPrice: price, lineDiscount: 0 }],
    orderDiscount: 0,
    couponDiscount: 0,
    grandTotal: qty * price,
    payment: { cash: qty * price, bankTransfer: 0, tendered: qty * price },
    note,
  };
};
const post = (body: Record<string, unknown>, key: string) => quayGia("POST", url("/pos/sales"), body, key, "chu");

it("món mẫu có trong bộ giả", () => {
  expect(uuid(0x22, 0)).toBe(VID);
  expect(quayVariant(VID)?.available).toBeGreaterThan(1);
});

it("tài khoản thiếu quyền thì bị từ chối", () => {
  expect(quayGia("GET", url("/pos/shifts/current"), {}, undefined, "thukho")).toMatchObject({ status: 403 });
});

it("chưa mở ca thì không bán; mở ca rồi bán: trừ tồn, cùng khóa chỉ một hóa đơn; quá tồn thì từ chối", () => {
  expect(post(sale(1), "k0")).toMatchObject({ status: 409, body: { error: "shift_not_open" } });
  expect(quayGia("POST", url("/pos/shifts"), { openingCash: 500_000 }, "s1", "chu")).toMatchObject({ status: 201 });
  expect(quayGia("POST", url("/pos/shifts"), { openingCash: 0 }, "s2", "chu")).toMatchObject({ status: 409 });
  const before = quayVariant(VID)?.available ?? 0;
  const first = post(sale(1), "k1");
  expect(first).toMatchObject({ status: 201 });
  expect(post(sale(1), "k1")).toBe(first);
  expect(SALES).toHaveLength(1);
  expect(quayVariant(VID)?.available).toBe(before - 1);
  expect(post(sale(before), "k2")).toMatchObject({
    status: 409,
    body: { error: "insufficient_stock", variantId: VID, available: before - 1 },
  });
  expect(post({ ...sale(1), payment: { cash: 1, bankTransfer: 0, tendered: 1 } }, "k3")).toMatchObject({
    status: 422,
    body: { error: "payment_short" },
  });
});

it("ghi chú thử lỗi: mất mạng thì không trả lời; mạng chập chờn thì ghi xong mới rớt, gửi lại cùng khóa nhận hóa đơn cũ", () => {
  expect(post(sale(1, "mất mạng"), "k4")).toEqual({ drop: true });
  const n = SALES.length;
  expect(post(sale(1, "Mạng chập chờn"), "k5")).toEqual({ drop: true });
  expect(SALES).toHaveLength(n + 1);
  expect(post(sale(1, "Mạng chập chờn"), "k5")).toMatchObject({ status: 201 });
  expect(SALES).toHaveLength(n + 1);
  expect(post(sale(1, "đổi giá"), "k6")).toMatchObject({ status: 409, body: { error: "campaign_changed" } });
  expect(post(sale(1, "đổi giá"), "k7")).toMatchObject({ status: 201 });
});
