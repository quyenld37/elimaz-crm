import { describe, expect, it } from "vitest";
import { ApiError } from "../../app/errors";
import {
  attributeErrorText,
  attributeErrors,
  attributePatch,
  filterAttributes,
  filterValues,
  valueError,
} from "./attributeRules";
import type { AttributeRow } from "./pendingApi";

const row: AttributeRow = {
  id: "0195-abc123",
  code: "chat-lieu",
  name: "Chất liệu vải",
  position: 2,
  version: 4,
  productCount: 0,
  values: [],
};
const colors = [
  { id: "1", value: "Đỏ đô" },
  { id: "2", value: "Be sữa" },
];

describe("lọc", () => {
  it("không kể dấu, hoa thường; ID, Tên, Mã cùng phải khớp", () => {
    expect(filterValues(colors, "DO do").map((v) => v.id)).toEqual(["1"]);
    expect(filterAttributes([row], { id: "ABC", name: "chat lieu", code: "" })).toEqual([row]);
    expect(filterAttributes([row], { id: "", name: "chat", code: "color" })).toEqual([]);
  });
});

describe("tên giá trị", () => {
  it("gõ không dấu trùng giá trị có dấu; gõ khác dấu thì thêm được", () => {
    expect(valueError(colors, "do  do", "color")).toBe('Đã có giá trị "Đỏ đô"');
    expect(valueError(colors, "ĐỎ ĐÔ", "color")).toBe('Đã có giá trị "Đỏ đô"');
    expect(valueError(colors, "Đỏ đỏ", "color")).toBeUndefined();
  });
  it("đổi tên: đổi dấu, hoa thường của chính nó thì được; trùng giá trị khác thì chặn theo cùng luật", () => {
    expect(valueError(colors, "Đỏ Đô", "color", "1")).toBeUndefined();
    expect(valueError(colors, "be sua", "color", "1")).toBe('Đã có giá trị "Be sữa"');
    expect(valueError(colors, "Be sửa", "color", "1")).toBeUndefined();
  });
  it("màu, size tối đa 50 ký tự; không nhận dấu chấm phẩy, không để trống", () => {
    expect(valueError([], "a".repeat(51), "size")).toBe("Tối đa 50 ký tự");
    expect(valueError([], "a".repeat(51), "chat-lieu")).toBeUndefined();
    expect(valueError([], "a;b", "color")).toBeDefined();
    expect(valueError([], "  ", "color")).toBeDefined();
  });
});

describe("thuộc tính", () => {
  it("mã sai dạng hoặc đã có thì báo; lúc sửa không xét mã", () => {
    const draft = { name: "Túi", code: "Túi ngực", position: "" };
    expect(attributeErrors(draft, [], false).code).toBeDefined();
    expect(attributeErrors({ ...draft, code: "COLOR" }, ["color"], false).code).toBe("Mã này đã có");
    expect(attributeErrors(draft, [], true)).toEqual({});
  });
  it("chỉ gửi trường đã đổi, kèm version lúc mở", () => {
    expect(attributePatch(row, { name: "Chất liệu vải ", code: "chat-lieu", position: "2" })).toBeNull();
    expect(attributePatch(row, { name: "Chất liệu", code: "chat-lieu", position: "" })).toEqual({
      version: 4,
      name: "Chất liệu",
    });
  });
});

describe("câu lỗi xóa", () => {
  it("đang dùng thì kèm số sản phẩm của máy chủ", () => {
    const e = new ApiError({ status: 409, code: "attribute_in_use", details: { products: 3 } });
    expect(attributeErrorText(e)).toBe("Đang dùng ở 3 sản phẩm, chưa xóa được");
  });
});
