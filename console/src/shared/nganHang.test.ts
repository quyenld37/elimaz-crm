import { describe, expect, it } from "vitest";
import { BANKS, bankOf, searchBanks } from "./nganHang";

const first = (q: string) => searchBanks(q)[0]?.name;

describe("danh sách ngân hàng", () => {
  it("BIN đủ 6 số, không trùng; tên vừa giới hạn 120 byte của máy chủ", () => {
    expect(BANKS.length).toBeGreaterThan(70);
    for (const b of BANKS) {
      expect(b.bin).toMatch(/^\d{6}$/u);
      expect(b.name.length).toBeGreaterThan(0);
      expect(new TextEncoder().encode(b.name).length).toBeLessThanOrEqual(120);
    }
    expect(new Set(BANKS.map((b) => b.bin)).size).toBe(BANKS.length);
  });

  it.each(["vcb", "vietcom", "VIETCOMBANK", "ngoại thương", "ngoai thuong", "970436", " viet com "])(
    "tìm %j ra Vietcombank đầu tiên",
    (q) => {
      expect(first(q)).toBe("Vietcombank");
    },
  );

  it("chữ đ, chữ trống, không có", () => {
    expect(searchBanks("đầu tư").map((b) => b.name)).toContain("BIDV");
    expect(searchBanks("")).toHaveLength(BANKS.length);
    expect(searchBanks("khongconganhang")).toEqual([]);
    expect(bankOf("970407")?.name).toBe("Techcombank");
    expect(bankOf("000000")).toBeUndefined();
  });
});
