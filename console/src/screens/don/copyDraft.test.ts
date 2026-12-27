// Copy đơn khi thiếu quyền sửa giá, chiết khấu: máy chủ từ chối 403 nên form không được mang giá, giảm giá của đơn gốc.
import { describe, expect, it } from "vitest";
import type { Order } from "../../api";
import { chanTaoDon } from "../../../qa/fakeDon.ts";
import { copyDraft } from "./formRules";

const item = (variantId: string, unitPrice: number, lineDiscount = 0) => ({
  id: variantId,
  variantId,
  sku: variantId,
  name: variantId,
  qty: 1,
  unitPrice,
  lineDiscount,
});
// Chỉ các trường copyDraft đọc.
const order = (items: ReturnType<typeof item>[], orderDiscount = 0) =>
  ({ id: "o", code: "DH1", customerId: "c", items, orderDiscount }) as unknown as Order;
const list = new Map([
  ["a", 450_000],
  ["b", 200_000],
]);
const full = { discount: true, price: true };
const src = order([item("a", 399_000, 10_000), item("b", 200_000)], 20_000);

describe("copyDraft theo quyền", () => {
  it("đủ quyền: giữ giá và giảm giá của đơn gốc, không báo gì", () => {
    const d = copyDraft(src, full, list);
    expect(d.lines.map((l) => [l.price, l.discount.text])).toEqual([
      [399_000, "10.000"],
      [200_000, ""],
    ]);
    expect(d.lines.every((l) => l.price !== l.base)).toBe(true);
    expect(d.orderDiscount.text).toBe("20.000");
    expect(d.notice).toBe("");
  });
  it("thiếu quyền sửa giá: lấy giá niêm yết, không gửi unitPrice, báo đúng số món đã đổi", () => {
    const d = copyDraft(src, { discount: true, price: false }, list);
    expect(d.lines.map((l) => [l.price, l.base, l.priceText])).toEqual([
      [450_000, 450_000, "450.000"],
      [200_000, 200_000, "200.000"],
    ]);
    expect(d.notice).toBe("Bạn không có quyền sửa giá nên 1 sản phẩm lấy giá bán hiện tại.");
  });
  it("thiếu quyền chiết khấu: bỏ giảm tay, báo; đơn gốc không giảm, giá không đổi thì im", () => {
    const d = copyDraft(src, { discount: false, price: true }, list);
    expect([d.orderDiscount.text, ...d.lines.map((l) => l.discount.text)]).toEqual(["", "", ""]);
    expect(d.notice).toBe("Bạn không có quyền sửa chiết khấu nên đơn copy đã bỏ giảm giá của đơn gốc.");
    expect(copyDraft(order([item("b", 200_000)]), { discount: false, price: false }, list).notice).toBe("");
  });
  it("thiếu cả hai: một dòng nêu cả hai phần", () => {
    const d = copyDraft(src, { discount: false, price: false }, list);
    expect(d.notice).toBe(
      "Bạn không có quyền sửa giá nên 1 sản phẩm lấy giá bán hiện tại. Bạn không có quyền sửa chiết khấu nên đơn copy đã bỏ giảm giá của đơn gốc.",
    );
  });
});

describe("API giả chặn tạo đơn như máy chủ", () => {
  const body = (over: Record<string, unknown>, line: Record<string, unknown> = {}) => ({
    items: [{ variantId: "la", qty: 1, ...line }],
    ...over,
  });
  it("giá khác niêm yết hay có giảm tay mà thiếu quyền: 403", () => {
    expect(chanTaoDon(body({}, { unitPrice: 1 }), [])?.status).toBe(403);
    expect(chanTaoDon(body({ orderDiscount: 1000 }), [])?.status).toBe(403);
    expect(chanTaoDon(body({}, { lineDiscount: 1000 }), [])?.status).toBe(403);
    expect(chanTaoDon(body({ orderDiscount: 0 }, { lineDiscount: 0 }), [])).toBeUndefined();
    expect(
      chanTaoDon(body({ orderDiscount: 1000 }, { unitPrice: 1 }), ["order.price", "order.discount"]),
    ).toBeUndefined();
  });
});
