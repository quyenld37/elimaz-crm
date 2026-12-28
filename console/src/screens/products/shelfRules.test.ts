import { describe, expect, it } from "vitest";
import { ApiError } from "../../app/errors";
import { missingOf, productUrl } from "./shelfRules";

const refuse = (reasons: unknown, code = "not_ready_for_shelf") =>
  new ApiError({ status: 422, code, details: { reasons } });

describe("missingOf", () => {
  it("đủ mọi lý do: mỗi lý do một câu và chỗ sửa", () => {
    const all = ["no_variant", "no_price", "no_image", "image_processing", "no_category", "missing_attr:chat-lieu"];
    expect(missingOf(refuse(all), [{ code: "chat-lieu", name: "Chất liệu" }])).toEqual([
      { text: "Chưa có màu, size nào đang bán", at: "variants" },
      { text: "Có sản phẩm con giá bán bằng 0", at: "variants" },
      { text: "Chưa có ảnh", at: "images" },
      { text: "Ảnh đang xử lý, thử lại sau ít phút", at: "images" },
      { text: "Chưa chọn danh mục", at: "category" },
      { text: "Chưa chọn Chất liệu", at: "attributes" },
    ]);
  });
  it("lỗi khác → null; lý do lạ hay thân hỏng → bỏ qua", () => {
    expect(missingOf(refuse(["no_image"], "version_conflict"))).toBeNull();
    expect(missingOf(new Error("x"))).toBeNull();
    expect(missingOf(refuse(["la", 1]))).toEqual([]);
    expect(missingOf(refuse(undefined))).toEqual([]);
  });
});

it("productUrl: bỏ dấu, gạch nối, mã ở cuối", () => {
  expect(productUrl("web.vn", { name: " Đầm suông  cổ vuông (Be) ", code: "EA27.001" })).toBe(
    "https://web.vn/san-pham/dam-suong-co-vuong-be-ea27-001",
  );
  expect(productUrl("web.vn", { name: "!!!", code: "A1" })).toBe("https://web.vn/san-pham/san-pham-a1");
});
