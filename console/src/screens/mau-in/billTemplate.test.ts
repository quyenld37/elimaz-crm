// Mẫu gốc Hóa đơn bán lẻ phải qua đúng bộ kiểm mẫu của màn (cùng luật với máy chủ), và hóa đơn mẫu điền đủ mọi từ khóa.
import { expect, it } from "vitest";
import { BILL_KIND_PRINT, printDoc } from "../../shared/in/printTemplates";
import { sampleValues } from "../../shared/in/sample";
import { BILL_KEYWORDS } from "../../shared/in/shopTemplates";
import { kindName, savedKey } from "./paperTypes";
import { scanTemplate } from "./templateCheck";

it("mẫu gốc không có từ khóa lạ, thẻ hay kiểu chữ bị cấm", () => {
  expect(scanTemplate(BILL_KIND_PRINT.body, BILL_KEYWORDS)).toEqual({ words: [], problem: null, broken: false });
});

it("hóa đơn mẫu có giá trị cho mọi từ khóa, bản xem trước không còn từ khóa trống", () => {
  const values = sampleValues("hoadon", undefined);
  for (const k of BILL_KEYWORDS) {
    const list = k.list === undefined ? undefined : values[k.list];
    const has = typeof list === "object" ? list[0] : values;
    expect(has, k.key).toHaveProperty(k.key);
  }
  const html = printDoc(BILL_KIND_PRINT, [values]);
  expect(html).not.toMatch(/\{\{/u);
  expect(html).toContain("Tiền thừa</td><td>300.000đ");
});

it("là loại riêng trong ô Loại phiếu, máy chủ chưa lưu mẫu", () => {
  expect(kindName("hoadon")).toBe("Hóa đơn bán lẻ");
  expect(savedKey("hoadon")).toBeUndefined();
  expect(savedKey("k80")).toBe("k80");
});
