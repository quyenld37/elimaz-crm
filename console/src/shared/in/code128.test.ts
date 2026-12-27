// Mã vạch in ra phải quét được: bảng vạch đúng cấu trúc, số kiểm đúng ví dụ đã biết.
import { expect, it } from "vitest";
import { PATTERN_LIST, barcodeSvg, code128 } from "./code128";

it("bảng vạch: 107 ký hiệu khác nhau, mỗi ký hiệu 11 ô, vạch đen chẵn ô, riêng kết thúc 13 ô", () => {
  expect(new Set(PATTERN_LIST).size).toBe(107);
  PATTERN_LIST.forEach((p, i) => {
    const w = Array.from(p, Number);
    expect(w.reduce((a, b) => a + b, 0)).toBe(i === 106 ? 13 : 11);
    if (i < 106) expect(w.reduce((a, b, k) => a + (k % 2 === 0 ? b : 0), 0) % 2).toBe(0);
  });
});
it("số kiểm: ví dụ PJJ123C của Wikipedia là 54 ở bộ A, bộ B là 55", () => {
  expect(code128("PJJ123C")?.at(-2)).toBe(55);
});
it("chữ có dấu hay trống: không vẽ mã vạch", () => {
  expect(barcodeSvg("")).toBe("");
  expect(barcodeSvg("Đơn 1")).toBe("");
});
