// Phiếu nào được Sửa, Xóa; sửa phiếu gửi giá thế nào để không làm mất giá cũ.
import { describe, expect, it } from "vitest";
import { toEditLines, type EditLine } from "./documentRules";
import { moveActions } from "./moveActions";
import type { StockMove } from "../../api";

const row = (patch: Partial<StockMove>): StockMove => ({
  key: "doc:PN1",
  code: "PN1",
  at: "2026-12-25T00:00:00Z",
  warehouseId: "w1",
  warehouseName: "Kho",
  direction: "in",
  source: "supplier",
  skus: 1,
  units: 1,
  note: "",
  documentId: "d1",
  editable: true,
  ...patch,
});

describe("moveActions", () => {
  it("phiếu nhập, xuất lập tay có Sửa, Xóa", () => {
    expect(moveActions(row({}), { post: true })).toEqual(["view", "edit", "delete"]);
    expect(moveActions(row({ source: "other", direction: "out" }), { post: true })).toEqual(["view", "edit", "delete"]);
  });
  it("phiếu Giao hàng, Bù trừ không có Sửa, Xóa, kể cả khi dữ liệu ghi nhầm là sửa được", () => {
    const delivery = row({ source: "delivery", orderId: "o1", documentId: undefined, editable: false });
    expect(moveActions(delivery, { post: true })).toEqual(["view", "openOrder"]);
    expect(moveActions(row({ source: "delivery", orderId: "o1" }), { post: true })).toEqual(["view", "openOrder"]);
    expect(moveActions(row({ source: "stocktake" }), { post: true })).toEqual(["view"]);
  });
  it("thiếu quyền ghi sổ, hay phiếu không sửa được: không có Sửa, Xóa", () => {
    expect(moveActions(row({}), { post: false })).toEqual(["view"]);
    expect(moveActions(row({ editable: false }), { post: true })).toEqual(["view"]);
    expect(moveActions(row({ documentId: undefined }), { post: true })).toEqual(["view"]);
  });
});

const line = (variantId: string, qty: string, cost = ""): EditLine => ({ variantId, qty, cost });

describe("toEditLines", () => {
  const base = [line("a", "2", "150.000"), line("b", "1")];
  it("thiếu quyền giá: không dòng nào có khóa unitCost, máy chủ giữ giá cũ", () => {
    const sent = toEditLines([line("a", "5"), line("b", "1"), line("c", "3")], base, false);
    expect(sent).toEqual([
      { variantId: "a", quantity: 5 },
      { variantId: "b", quantity: 1 },
      { variantId: "c", quantity: 3 },
    ]);
    expect(sent.some((l) => "unitCost" in l)).toBe(false);
  });
  it("có quyền giá: xóa trắng ô giá của dòng cũ thì gửi null", () => {
    expect(toEditLines([line("a", "2", ""), line("b", "1", "90.000")], base, true)).toEqual([
      { variantId: "a", quantity: 2, unitCost: null },
      { variantId: "b", quantity: 1, unitCost: 90_000 },
    ]);
  });
  it("dòng mới không gõ giá thì không gửi unitCost", () => {
    const [sent] = toEditLines([line("c", "1")], base, true);
    expect(sent).toEqual({ variantId: "c", quantity: 1 });
    expect(sent !== undefined && "unitCost" in sent).toBe(false);
  });
});
