import { expect, it } from "vitest";
import { likeText, sharedSkus } from "./duplicateRules";

const order = (...lines: [string, number][]) => ({
  lineCount: lines.length,
  lines: lines.map(([sku, qty]) => ({ sku, qty, name: sku, unitPrice: 100_000 })),
});

it("cùng sản phẩm, cùng số lượng là giống hệt, không kể thứ tự dòng hay tách dòng", () => {
  expect(likeText(order(["A", 1], ["B", 2]), order(["B", 2], ["A", 1]))).toBe("Giống hệt");
  expect(likeText(order(["A", 2]), order(["A", 1], ["A", 1]))).toBe("Giống hệt");
});

it("khác số lượng hay thừa sản phẩm thì chỉ là chung", () => {
  expect(likeText(order(["A", 1]), order(["A", 2]))).toBe("Chung 1 sản phẩm");
  expect(likeText(order(["A", 1], ["B", 1]), order(["A", 1]))).toBe("Chung 1 sản phẩm");
  expect([...sharedSkus(order(["A", 1], ["B", 1]), order(["B", 1], ["C", 1]))]).toEqual(["B"]);
});

it("đơn dài bị cắt dòng: không nói giống hệt", () => {
  expect(likeText({ ...order(["A", 1]), lineCount: 25 }, { ...order(["A", 1]), lineCount: 25 })).toBe(
    "Chung 1 sản phẩm",
  );
  expect(likeText({ ...order(["A", 1]), lineCount: 25 }, order(["B", 1]))).toBe("Có sản phẩm chung");
});
