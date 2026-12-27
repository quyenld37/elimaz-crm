// Hai bản dữ liệu giả nối nhau: sản phẩm bên màn Sản phẩm tìm được ở form thêm đơn, và tìm không dấu được.
import { expect, it } from "vitest";
import { donGia } from "./fakeDon.ts";
import { PRODUCTS } from "./fakeSanPhamList.ts";

it("tìm ở form đơn thấy sản phẩm của màn Sản phẩm", () => {
  const code = PRODUCTS[0]?.code ?? "";
  const found = (q: string) =>
    JSON.stringify(donGia("GET", new URL(`http://gia/api/v1/catalog/variants/search?q=${encodeURIComponent(q)}`), {}));
  expect(found(code)).toContain(`${code}-`);
  expect(found("khan lua vuong")).toContain(`${code}-`);
  expect(found("khong-co-ma-nay")).not.toContain(`${code}-`);
});
