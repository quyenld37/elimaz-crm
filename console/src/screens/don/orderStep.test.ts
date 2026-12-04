import { describe, expect, it } from "vitest";
import { nextStep } from "./orderStep";

const all = () => true;
const only =
  (...p: string[]) =>
  (x: string) =>
    p.includes(x);

describe("nextStep (D4)", () => {
  it("đơn mới chờ duyệt giảm giá: có quyền duyệt → 'Duyệt giảm giá và xác nhận'; nháp → 'Duyệt giảm giá'", () => {
    expect(nextStep({ status: "new", pendingReason: "discount_approval" }, all)).toEqual({
      kind: "approve",
      text: "Duyệt giảm giá và xác nhận",
    });
    expect(nextStep({ status: "draft", pendingReason: "discount_approval" }, all)).toEqual({
      kind: "approve",
      text: "Duyệt giảm giá",
    });
  });

  it("chờ duyệt mà chỉ có quyền xác nhận: Xác nhận mờ kèm lý do", () => {
    expect(nextStep({ status: "new", pendingReason: "discount_approval" }, only("order.confirm"))).toEqual({
      kind: "blocked",
      text: "Xác nhận",
      why: "Cần duyệt giảm giá trước",
    });
  });

  it("nháp thiếu địa chỉ: mờ kèm lý do; đủ địa chỉ hoặc đơn mới: Xác nhận", () => {
    expect(nextStep({ status: "draft" }, only("order.confirm"))?.kind).toBe("blocked");
    expect(nextStep({ status: "draft", addressComplete: true }, only("order.confirm"))).toEqual({
      kind: "confirm",
      text: "Xác nhận",
    });
    expect(nextStep({ status: "new" }, only("order.confirm"))?.kind).toBe("confirm");
  });

  it("không quyền, hoặc đơn đã xác nhận: không có bước", () => {
    expect(nextStep({ status: "new" }, only())).toBeNull();
    expect(nextStep({ status: "confirmed" }, all)).toBeNull();
  });
});
