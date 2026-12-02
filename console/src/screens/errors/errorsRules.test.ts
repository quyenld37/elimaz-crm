// Luật hiện của màn Sự kiện lỗi (kế hoạch M1 Task 330): giờ theo múi Việt Nam, số lần có dấu chấm nghìn, mã nhận
// diện 6 ký tự đầu.
import { describe, expect, it } from "vitest";
import { clockTime, copyText, countText, errorCopyText, shortId } from "./errorsRules";

describe("clockTime", () => {
  it("ra HH:mm:ss theo giờ Việt Nam", () => {
    expect(clockTime(Date.parse("2026-11-18T07:32:05Z"))).toBe("14:32:05");
  });
});

describe("countText", () => {
  it("dấu chấm ngăn nghìn như mockup", () => {
    expect(countText(1204)).toBe("1.204");
    expect(countText(9)).toBe("9");
    expect(countText(1234567)).toBe("1.234.567");
  });
});

describe("shortId", () => {
  it("6 ký tự đầu của dấu vân tay", () => {
    expect(shortId("a3f9c1d2e4b5")).toBe("a3f9c1");
    expect(shortId("abc")).toBe("abc");
  });
});

describe("errorCopyText, copyText (H8)", () => {
  const e = { fingerprint: "a1f9c2aa77", name: "TypeError", role: "worker", count: 1204, message: "" };
  it("văn bản chép đủ mã, tên, tiến trình, số lần; bỏ dòng nội dung khi rỗng", () => {
    expect(errorCopyText(e)).toBe("Mã: a1f9c2aa77\nLỗi: TypeError\nTiến trình: worker\nSố lần 24 giờ: 1204");
    expect(errorCopyText({ ...e, message: "x" }).endsWith("\nx")).toBe(true);
  });
  it("trình duyệt không cho chép → false, không ném", async () => {
    Object.defineProperty(globalThis, "navigator", { value: { clipboard: undefined }, configurable: true });
    expect(await copyText("a")).toBe(false);
  });
});
