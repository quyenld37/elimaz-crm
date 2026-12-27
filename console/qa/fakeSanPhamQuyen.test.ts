// Thiếu quyền xem giá: máy chủ không gửi costPrice, avgCost, dữ liệu giả cũng vậy.
import { afterAll, expect, it } from "vitest";
import { khoGia } from "./fakeKho.ts";
import { sanPhamFormGia } from "./fakeSanPhamForm.ts";
import { PRODUCTS, sanPhamGia } from "./fakeSanPhamList.ts";

const url = (path: string) => new URL(`http://gia/api/v1${path}`);
const text = (path: string) => {
  const reply =
    khoGia("GET", url(path)) ?? sanPhamFormGia("GET", url(path), {}, "") ?? sanPhamGia("GET", url(path), {});
  return JSON.stringify(reply?.body);
};
const id = PRODUCTS[0]?.id ?? "";
const PATHS = [
  "/catalog/products?include=variants&limit=100",
  `/catalog/products/${id}`,
  `/inventory/move-lines?productId=${id}`,
];

afterAll(() => {
  sanPhamGia("POST", url("/gia/san-pham"), {});
});

it("có quyền thì gửi giá nhập, giá vốn; thiếu quyền thì không có trường nào", () => {
  expect(text(PATHS[0] ?? "")).toContain('"avgCost"');
  expect(text(PATHS[0] ?? "")).toContain('"costPrice"');
  expect(text(PATHS[1] ?? "")).toContain('"costPrice"');
  sanPhamGia("POST", url("/gia/san-pham"), { gia: false });
  for (const path of PATHS) {
    expect(text(path)).not.toMatch(/"(costPrice|avgCost)"/);
  }
});
