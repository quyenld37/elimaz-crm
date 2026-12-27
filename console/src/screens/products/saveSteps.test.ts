// Luật lưu sản phẩm đụng tiền và tồn (plan việc 2, bước 1).
import { describe, expect, it } from "vitest";
import { findValue, imageStep, nextStep, type FormImage } from "./saveSteps";

describe("nextStep", () => {
  it("chưa có productId thì tạo sản phẩm", () => {
    expect(nextStep({}, true)).toBe("product");
  });
  it.each([
    ["tạo phiếu", { productId: "p" }, "document"],
    ["ghi dòng", { productId: "p", documentId: "d" }, "lines"],
    ["ghi sổ", { productId: "p", documentId: "d", linesSaved: true }, "post"],
  ] as const)("đã có sản phẩm, lỗi ở %s thì làm tiếp đúng bước đó", (_, progress, step) => {
    expect(nextStep(progress, true)).toBe(step);
  });
  it("không gõ tồn đầu hay đã ghi sổ thì xong, không bao giờ tạo lại", () => {
    expect(nextStep({ productId: "p" }, false)).toBe("done");
    expect(nextStep({ productId: "p", documentId: "d", linesSaved: true, posted: true }, true)).toBe("done");
  });
});

describe("findValue", () => {
  const values = [
    { id: "1", value: "Đen" },
    { id: "2", value: "Bé" },
    { id: "3", value: "Be" },
  ];
  it.each(["den", "ĐEN", " Đen "])("%j ra Đen", (text) => {
    expect(findValue(values, text)).toEqual(values[0]);
  });
  it("gần giống mà khác chữ thì không nhận", () => {
    expect(findValue(values, "Đen nhám")).toBeNull();
    expect(findValue(values, "  ")).toBeNull();
  });
  it("hai giá trị chỉ khác dấu thì lấy đúng cái gõ", () => {
    expect(findValue(values, "be")).toEqual(values[2]);
    expect(findValue(values, "bé")).toEqual(values[1]);
  });
  it("gõ có dấu mà khác dấu thì không trùng", () => {
    const red = [{ id: "1", value: "Đỏ" }];
    expect(findValue(red, "Đô")).toBeNull();
    expect(findValue(red, "đỏ")).toEqual(red[0]);
    expect(findValue(red, "Do")).toEqual(red[0]);
    // "đ" cũng là dấu: "đo" không phải chữ hoàn toàn không dấu.
    expect(findValue(red, "đo")).toBeNull();
  });
  it("chữ có dấu gõ kiểu tổ hợp vẫn là một", () => {
    expect(findValue([{ id: "1", value: "Đỏ" }], "Đỏ".normalize("NFD"))).not.toBeNull();
  });
});

describe("imageStep", () => {
  const img = (id: string, color = ""): FormImage => ({ key: id, id, fileId: `f-${id}`, color });
  it("làm lần lượt: xóa, gắn mới, đổi màu, sắp lại; khớp thì hết", () => {
    const base = [img("a"), img("b")];
    const fresh: FormImage = { key: "new", fileId: "f-c", color: "Đen" };
    expect(imageStep(base, [img("b"), fresh])).toEqual({ kind: "delete", imageId: "a" });
    expect(imageStep([img("b")], [img("b"), fresh])).toEqual({ kind: "attach", fileId: "f-c", color: "Đen" });
    expect(imageStep(base, [img("a", "Đen"), img("b")])).toEqual({ kind: "color", imageId: "a", color: "Đen" });
    expect(imageStep(base, [img("b"), img("a")])).toEqual({ kind: "reorder", imageIds: ["b", "a"] });
    expect(imageStep(base, base)).toBeNull();
  });
});
