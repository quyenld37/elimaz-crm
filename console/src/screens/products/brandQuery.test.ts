// Luật thuần của màn Thương hiệu và chữ của tab Khuyến mại, Lịch sử sửa.
import { expect, it } from "vitest";
import type { Brand } from "../../api";
import { ApiError } from "../../app/errors";
import { brandBody, brandErrorText, brandErrors, draftOfBrand, filterBrands } from "./brandQuery";
import { historyVariant, promotionValue } from "./detailFacts";

const brand = (name: string, extra: Partial<Brand> = {}): Brand => ({
  id: name,
  name,
  code: "",
  note: "",
  position: 0,
  status: "active",
  version: 1,
  productCount: 0,
  ...extra,
});
const NO = { name: "", code: "", status: "" };

it("lọc theo tên bỏ dấu, mã, trạng thái", () => {
  const rows = [brand("Áo Việt", { code: "AV" }), brand("Elimaz", { code: "ELZ", status: "hidden" })];
  const names = (f: Partial<typeof NO>) => filterBrands(rows, { ...NO, ...f }).map((b) => b.name);
  expect(names({})).toEqual(["Áo Việt", "Elimaz"]);
  expect(names({ name: "ao viet" })).toEqual(["Áo Việt"]);
  expect(names({ code: "elz" })).toEqual(["Elimaz"]);
  expect(names({ status: "active" })).toEqual(["Áo Việt"]);
});

it("thân gửi đi đủ mọi trường, thứ tự trống là 0; thiếu tên, thứ tự sai thì báo", () => {
  const d = { ...draftOfBrand(), name: " Elimaz " };
  expect(brandBody(d)).toEqual({ name: "Elimaz", code: "", note: "", position: 0, status: "active" });
  expect(brandErrors(d)).toEqual({});
  expect(Object.keys(brandErrors({ ...d, name: " ", position: "x" }))).toEqual(["name", "position"]);
});

it("xóa thương hiệu đang dùng: nói còn bao nhiêu sản phẩm", () => {
  const e = new ApiError({ status: 409, code: "brand_in_use", details: { products: 12 } });
  expect(brandErrorText(e)).toContain("12");
});

it("mức ưu đãi của chương trình; dòng lịch sử của sản phẩm con có tên màu, size", () => {
  expect(promotionValue({ percent: 20 })).toBe("Giảm 20%");
  expect(promotionValue({ salePrice: 149_000 })).toContain("149.000");
  const log = { id: "l", actorType: "staff", action: "x", changedFields: [], createdAt: "" } as const;
  const v = {
    id: "v1",
    sku: "A",
    barcode: "",
    color: "Đen",
    size: "S",
    price: 1,
    status: "active",
    version: 1,
  } as const;
  const variants = [{ ...v, productId: "p" }];
  expect(
    historyVariant({ ...log, changedFields: [], entityType: "catalog.variant", entityId: "v1" }, variants),
  ).toContain("Đen");
  expect(
    historyVariant({ ...log, changedFields: [], entityType: "catalog.product", entityId: "p" }, variants),
  ).toBeUndefined();
});
