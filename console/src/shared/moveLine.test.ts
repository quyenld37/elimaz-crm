import { expect, test } from "vitest";
import { listPrice, moveNote } from "./moveLine";

test("Giá là giá trước khi giảm; phiếu không có giảm giá thì là đơn giá của phiếu", () => {
  expect(listPrice({ quantity: 2, unitPrice: 90_000, total: 180_000, discount: 20_000 })).toBe(100_000);
  expect(listPrice({ quantity: 2, unitPrice: 50_000, total: 100_000 })).toBe(50_000);
  expect(listPrice({ quantity: 2 })).toBeUndefined();
});

test("Ghi chú trên danh sách: của phiếu rồi tới của đơn", () => {
  expect(moveNote({ note: "Từ đơn hàng DH1", orderNote: "Gói kỹ" })).toBe("Từ đơn hàng DH1 · Gói kỹ");
  expect(moveNote({ note: "" })).toBe("");
});
