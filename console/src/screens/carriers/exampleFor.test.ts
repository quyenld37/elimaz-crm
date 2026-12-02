import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exampleFor } from "./carrierRules";

describe("exampleFor (Task 657: ô số có chữ gợi ý)", () => {
  it.each([
    ["giờ", "VD: 48"],
    ["ngày", "VD: 7"],
    ["phút", "VD: 30"],
    ["bp", "VD: 25"],
    ["%", "VD: 25"],
    ["lạ", "VD: 10"],
  ])("đơn vị %s → %s", (unit, want) => {
    expect(exampleFor(unit)).toBe(want);
  });
});

describe("CSS chữ dài (Task 657)", () => {
  const flat = (p: string) => readFileSync(join(import.meta.dirname, p), "utf8").replace(/\s+/g, " ");
  it("Cài đặt giao hàng, Tự gửi hãng: nhãn, tiêu đề tự xuống dòng, ô co được", () => {
    const css = flat("carriers.css");
    expect(css).toContain(".carriers .field > span");
    expect(css).toContain("overflow-wrap: anywhere");
    expect(css).toContain(".carriers .field");
  });
  it("Nhận hàng hoàn: mã, SKU dài tự xuống dòng", () => {
    const css = flat("../warehouse/warehouse.css");
    expect(css).toContain(".rcv .tl li > *");
    expect(css).not.toMatch(/(^|\} )\.card h2/);
    expect(css).toContain("overflow-wrap: anywhere");
  });
});
