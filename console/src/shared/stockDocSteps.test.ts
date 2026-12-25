import { describe, expect, it } from "vitest";
import { linesChanged, nextStep, type DocProgress } from "./stockDocSteps";

describe("nextStep của phiếu kho", () => {
  it.each([
    ["tạo phiếu", {}, "document"],
    ["ghi dòng", { documentId: "d" }, "lines"],
    ["ghi sổ", { documentId: "d", linesSaved: true }, "post"],
  ] as const)("lỗi ở %s thì làm tiếp đúng bước đó", (_, progress: DocProgress, step) => {
    expect(nextStep(progress)).toBe(step);
  });
  it("sửa dòng sau khi đã ghi dòng thì quay lại ghi dòng, giữ nguyên phiếu", () => {
    const p = linesChanged({ documentId: "d", linesSaved: true });
    expect(p.documentId).toBe("d");
    expect(nextStep(p)).toBe("lines");
  });
  it("đã ghi sổ thì xong, không tạo lại", () => {
    expect(nextStep({ documentId: "d", linesSaved: true, posted: true })).toBe("done");
    expect(linesChanged({ documentId: "d", linesSaved: true, posted: true }).posted).toBe(true);
  });
});
