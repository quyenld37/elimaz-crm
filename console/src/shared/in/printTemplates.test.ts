// Từ khóa của mẫu in: chữ của khách không được thành mã HTML; đủ phiếu trên đúng số tờ; phiếu SPX không in số tiền thu.
import { expect, it } from "vitest";
import { ORDER_KINDS, fill, printDoc } from "./printTemplates";

it("fill: lọc HTML, giữ hình, lặp danh sách, hiện khối khi có chữ", () => {
  expect(fill("{{a}}|{{{b}}}|{{thieu}}", { a: "<img onerror=x>", b: "<svg/>" })).toBe("&lt;img onerror=x&gt;|<svg/>|");
  expect(fill("{{#l}}[{{ten}}-{{ma}}]{{/l}}", { ma: "D", l: [{ ten: "A&B" }, { ten: "C" }] })).toBe("[A&amp;B-D][C-D]");
  expect(fill("{{#g}}Ghi: {{g}}{{/g}}", { g: "" })).toBe("");
  expect(fill("{{#g}}Ghi: {{g}}{{/g}}", { g: "x" })).toBe("Ghi: x");
});
it("chữ của khách trông như từ khóa thì in nguyên, không bị thay", () => {
  const out = fill("{{#l}}{{ten}}{{/l}}", { b: "lộ", l: [{ ten: "{{b}}" }] });
  expect(out).not.toContain("lộ");
  expect(out).toBe("&#123;&#123;b}}");
});
it("4 phiếu 1 trang: 5 đơn ra 2 tờ; kiểu khác mỗi đơn một tờ", () => {
  const sheets = (key: string) => {
    const kind = ORDER_KINDS.find((k) => k.key === key);
    return kind === undefined ? 0 : printDoc(kind, Array(5).fill({})).split('class="to"').length - 1;
  };
  expect([sheets("a4x4"), sheets("a5"), sheets("nhan")]).toEqual([2, 5, 5]);
});
it("phiếu gửi SPX không in số tiền thu", () => {
  for (const k of ORDER_KINDS.filter((x) => ["a4", "a5", "a4x4"].includes(x.key))) {
    expect(printDoc(k, [{ tienThu: "799.000đ" }])).not.toContain("799.000đ");
  }
});
it("shop chưa có SĐT: phiếu không thừa dấu gạch sau tên shop", () => {
  for (const k of ORDER_KINDS.filter((x) => ["k80", "nhan"].includes(x.key))) {
    expect(printDoc(k, [{ tenShop: "ELIMAZ", sdtShop: "" }])).not.toContain("ELIMAZ -");
    expect(printDoc(k, [{ tenShop: "ELIMAZ", sdtShop: "0900 000 000" }])).toContain("ELIMAZ - 0900 000 000");
  }
});
