import { describe, expect, it } from "vitest";
import { coverDays, coverText, coverTone } from "./cover";

// Ca 8–10 của docs/yeu-cau/2026-12-16-tong-quan-bao-cao-khuyen-mai.md.
describe("Đủ bán … ngày", () => {
  it("ca 8: tồn 4, bán 62 cái / 14 ngày → dưới 1 ngày, đỏ", () => {
    const d = coverDays(4, 62, 14);
    expect(coverText(4, d)).toBe("dưới 1 ngày");
    expect(coverTone(d)).toBe("danger");
  });
  it("ca 9: tồn 9, bán 21 / 14 ngày → 6 ngày vàng; tồn 14, bán 19 → 10 ngày xanh", () => {
    expect(coverText(9, coverDays(9, 21, 14))).toBe("6 ngày");
    expect(coverTone(coverDays(9, 21, 14))).toBe("attention");
    expect(coverText(14, coverDays(14, 19, 14))).toBe("10 ngày");
    expect(coverTone(coverDays(14, 19, 14))).toBe("success");
  });
  it("ca 10: tồn 0 hay âm → hết hàng, đỏ; chưa bán cái nào → —", () => {
    expect(coverText(0, coverDays(0, 5, 7))).toBe("hết hàng");
    expect(coverTone(coverDays(-2, 5, 7))).toBe("danger");
    expect(coverText(5, coverDays(5, 0, 7))).toBe("—");
  });
});
