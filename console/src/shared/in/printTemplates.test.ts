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
it("phiếu gửi SPX khổ A4, A5 không in số tiền thu", () => {
  for (const k of ORDER_KINDS.filter((x) => ["a4", "a5"].includes(x.key))) {
    expect(printDoc(k, [{ tienThu: "799.000đ" }])).not.toContain("799.000đ");
  }
});
it("shop chưa có SĐT: phiếu không thừa dấu gạch sau tên shop", () => {
  for (const k of ORDER_KINDS.filter((x) => x.key === "k80")) {
    expect(printDoc(k, [{ tenShop: "ELIMAZ", sdtShop: "" }])).not.toContain("ELIMAZ -");
    expect(printDoc(k, [{ tenShop: "ELIMAZ", sdtShop: "0900 000 000" }])).toContain("ELIMAZ - 0900 000 000");
  }
});
it("đơn shop tự giao: không ghi SPX Express, in rõ số tiền thu; cả khi shop đã sửa mẫu", () => {
  for (const k of ORDER_KINDS) {
    for (const kind of [k, { ...k, body: `<p>Shop sửa</p>${k.body}` }]) {
      const doc = printDoc(kind, [{ tuGiao: "1", tienThu: "330.000đ" }]);
      expect(doc).not.toContain("SPX Express");
      expect(doc).not.toContain("ỨNG DỤNG TÀI XẾ");
      expect(doc).toContain("330.000đ");
    }
  }
});
it("in chung một lượt: đơn SPX vẫn giữ nguyên mẫu SPX", () => {
  const a5 = ORDER_KINDS.filter((k) => k.key === "a5");
  expect(a5).toHaveLength(1);
  for (const k of a5) {
    const doc = printDoc(k, [
      { tuGiao: "1", tienThu: "330.000đ" },
      { tuGiao: "", tienThu: "799.000đ" },
    ]);
    expect(doc.split("SPX Express").length - 1).toBe(1);
    expect(doc).not.toContain("799.000đ");
  }
});
it("chưa gửi hãng: khổ 80mm và 4 phiếu có mã vạch mã đơn; có mã vận đơn thì chỉ còn mã vạch vận đơn", () => {
  const images = { maVachDon: "[VACH DON]", maVach: "[VACH VD]", maQR: "[QR]" };
  for (const k of ORDER_KINDS.filter((x) => ["k80", "a4x4"].includes(x.key))) {
    const before = printDoc(k, [{ ...images, chuaGui: "1", coMa: "" }]);
    expect(before).toContain("[VACH DON]");
    expect(before).not.toContain("[VACH VD]");
    const after = printDoc(k, [{ ...images, chuaGui: "", coMa: "SPXVN1", maVanDon: "SPXVN1" }]);
    expect(after).not.toContain("[VACH DON]");
    expect(after).toContain("[VACH VD]");
  }
});
it("đã gửi hãng: khổ nào cũng có mã vạch vận đơn, A4, A5 và 4 phiếu có thêm mã QR", () => {
  for (const k of ORDER_KINDS) {
    const doc = printDoc(k, [{ coMa: "SPXVN1", maVanDon: "SPXVN1", maVach: "[VACH VD]", maQR: "[QR]" }]);
    expect(doc).toContain("[VACH VD]");
    expect(doc.includes("[QR]")).toBe(["a4", "a5", "a4x4"].includes(k.key));
  }
});
it("nhãn che SĐT như Nhanh; các khổ khác in đủ", () => {
  for (const k of ORDER_KINDS) {
    const doc = printDoc(k, [{ sdt: "0900 000 111", sdtAn: "******0111" }]);
    expect(doc.includes("0900 000 111")).toBe(k.key !== "nhan");
    expect(doc.includes("******0111")).toBe(k.key === "nhan");
  }
});
