import { expect, it } from "vitest";
import { purchaseName } from "./purchaseName";

it("tên chép lúc lên đơn đã kèm màu, size thì không lặp lại", () => {
  expect(purchaseName({ productName: "Đầm - Xanh / S", color: "Xanh", size: "S" })).toBe("Đầm - Xanh - S");
  expect(purchaseName({ productName: "Đầm", color: "Xanh", size: "S" })).toBe("Đầm - Xanh - S");
  expect(purchaseName({ productName: "Đầm", color: "", size: "" })).toBe("Đầm");
});
