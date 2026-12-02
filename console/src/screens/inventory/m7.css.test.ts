// Bố cục của các màn mở sổ, hàng hoàn cũ, nhà cung cấp (Task 273, 641) ở 360 px không cuộn ngang: jsdom không dàn trang nên
// kiểm các luật CSS giữ cột co được (minmax(0, 1fr), min-width: 0, tự xuống dòng mã dài) và điện thoại xếp một cột.
// Kiểm bằng trình duyệt thật ở e2e (chạy khi xong M7).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Prettier xuống dòng từng khai báo; so sánh sau khi gộp khoảng trắng.
const flat = (t: string) => t.replace(/\s+/g, " ");
const css = flat(readFileSync(join(import.meta.dirname, "m7.css"), "utf8"));
const stk = flat(readFileSync(join(import.meta.dirname, "stocktake.css"), "utf8"));

function rule(src: string, selector: string): string {
  const i = src.indexOf(`${selector} {`);
  if (i < 0) return "";
  return src.slice(i, src.indexOf("}", i) + 1);
}

describe("m7.css", () => {
  it.each([".m7-qrow", ".m7-lrow", ".m7-cand", ".m7-prog", ".m7-cols"])(
    "%s: cột đầu co được (không đẩy trang rộng ra)",
    (sel) => {
      const r = rule(css, sel);
      expect(r).toMatch(/minmax\(0, 1fr\)|min-width: 0|minmax\(0, 7fr\)/);
    },
  );
  it("mã hàng dài tự xuống dòng ở dòng quét và dòng hàng hoàn (.stk-sku)", () => {
    expect(rule(stk, ".stk-sku")).toContain("overflow-wrap: anywhere");
  });
  it("điện thoại: dòng hàng hoàn xếp hai cột, tình trạng chiếm cả dòng; hai cột của màn thành một", () => {
    expect(css).toMatch(
      /@media \(max-width: 759px\)[\s\S]*\.m7-lrow \{ grid-template-columns: minmax\(0, 1fr\) auto; \}/,
    );
    expect(css).toMatch(/\.m7-cols, \.m7-two \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  });
  it("S15: danh sách Đã nhập dính đầu cột phải trên máy tính, trôi bình thường trên điện thoại", () => {
    expect(rule(css, ".m7-list")).toContain("position: sticky");
    expect(css).toMatch(/\.m7-list \{ position: static; \}/);
  });
});

describe("stocktake.css (Kiểm kho)", () => {
  it("ô quét cao 48, điện thoại 52; nút − + của bộ đếm 44 trên điện thoại", () => {
    expect(rule(stk, ".stk-scan")).toContain("min-height: 48px");
    expect(stk).toMatch(/@media \(max-width: 759px\)[\s\S]*\.stk-scan \{ min-height: 52px; \}/);
    expect(stk).toMatch(/\.stk-stepper \.ui-btn \{ min-width: 44px; min-height: 44px; \}/);
  });
  it("hai cột đếm co được; điện thoại một cột", () => {
    expect(rule(stk, ".stk-grid")).toContain("minmax(0, 5fr) minmax(0, 7fr)");
    expect(stk).toMatch(/\.stk-grid \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  });
});
