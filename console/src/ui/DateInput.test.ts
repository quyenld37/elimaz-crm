import { describe, expect, it } from "vitest";
import { dmyToIso, maskDmy } from "./DateInput";

describe("maskDmy (gõ ô ngày dd/mm/yyyy)", () => {
  it("gõ toàn số: tự chèn dấu /", () => {
    expect(maskDmy("08032026")).toBe("08/03/2026");
    expect(maskDmy("0803")).toBe("08/03");
  });
  it("gõ hay dán có dấu / sau ngày, tháng một chữ số: thêm số 0, ra đúng ngày", () => {
    expect(maskDmy("1/11/2026")).toBe("01/11/2026");
    expect(maskDmy("1/3/2026")).toBe("01/03/2026");
    expect(dmyToIso(maskDmy("1/3/2026"))).toBe("2026-03-01");
  });
  it("gõ từng phím có dấu /: giữ dấu vừa gõ, không nhảy số", () => {
    expect(maskDmy("1/")).toBe("01/");
    expect(maskDmy("01/1")).toBe("01/1");
    expect(maskDmy("01/1/")).toBe("01/01/");
    expect(maskDmy("01/01/2")).toBe("01/01/2");
  });
  it("bỏ ký tự lạ, tối đa 8 chữ số", () => {
    expect(maskDmy("29-11-2026x")).toBe("29/11/2026");
    expect(maskDmy("291120261234")).toBe("29/11/2026");
  });
});
