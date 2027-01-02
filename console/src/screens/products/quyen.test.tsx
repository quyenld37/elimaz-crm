// @vitest-environment jsdom
// Thiếu từng khóa thì ẩn (hay khóa sẵn) đúng phần máy chủ sẽ từ chối.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderScreens } from "../../app/screenTestkit";
import { AttributeList } from "./AttributeList";
import { BrandList } from "./BrandList";
import { CategoryList } from "./CategoryList";
import { ProductList } from "./ProductList";
import { productRights } from "./productRights";
import { catalogApi, stubBrowser } from "./productsTestkit";

const WRITE = [
  "catalog.create",
  "catalog.update",
  "catalog.status",
  "catalog.delete",
  "catalog.image.upload",
  "catalog.image.delete",
  "catalog.category.manage",
  "catalog.attribute.manage",
  "catalog.attribute_value.manage",
];
const READ = ["catalog.read", "catalog.detail"];

beforeEach(() => {
  stubBrowser();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(permissions: readonly string[], path: string, element = <ProductList />) {
  vi.stubGlobal("fetch", vi.fn(catalogApi(permissions)));
  renderScreens([], path, [{ path: "/x", element }]);
}

const off = (el: HTMLElement) => el.matches(":disabled");
const button = (name: string | RegExp) => screen.queryByRole("button", { name });

it("productRights: sửa cần chi tiết và một trong hai khóa sửa; xóa cần chi tiết", () => {
  const rights = (keys: string[]) => productRights((p) => keys.includes(p));
  expect(rights(["catalog.update"]).edit).toBe(false);
  expect(rights(["catalog.detail", "catalog.update"]).edit).toBe(true);
  expect(rights(["catalog.detail", "catalog.status"]).edit).toBe(true);
  expect(rights(["catalog.delete"])).toMatchObject({ remove: false, deleted: true });
});

describe("form thêm sản phẩm", () => {
  it("chỉ có catalog.create: ô ghi sau khi tạo khóa sẵn, Trạng thái chỉ còn Mới", async () => {
    open([...READ, "catalog.create"], "/x?moi=1");
    const name = await screen.findByLabelText("Tên*");
    expect(off(name)).toBe(false);
    const status = screen.getByRole("combobox", { name: "Trạng thái" });
    expect(off(status)).toBe(true);
    expect(status.textContent).toContain("Mới");
    expect(off(screen.getByRole("combobox", { name: "Danh mục" }))).toBe(true);
    expect(off(screen.getByLabelText("Khối lượng (gram)"))).toBe(true);
    expect(button("Thêm nhanh danh mục")).toBeNull();
    expect(button(/Tải ảnh lên/u)).toBeNull();
    expect(button(/Tạo thuộc tính mới/u)).toBeNull();
  });

  it("đủ khóa ghi: mở hết", async () => {
    open([...READ, ...WRITE], "/x?moi=1");
    await screen.findByLabelText("Tên*");
    expect(off(screen.getByRole("combobox", { name: "Trạng thái" }))).toBe(false);
    expect(off(screen.getByRole("combobox", { name: "Danh mục" }))).toBe(false);
    expect(button("Thêm nhanh danh mục")).toBeTruthy();
    expect(button(/Tải ảnh lên/u)).toBeTruthy();
    expect(await screen.findByRole("button", { name: /Tạo thuộc tính mới/u })).toBeTruthy();
  });
});

describe("form sửa sản phẩm", () => {
  it("chỉ có catalog.status: đổi được trạng thái, không đổi được tên, ảnh", async () => {
    open([...READ, "catalog.status"], "/x?sua=p1");
    const name = await screen.findByLabelText("Tên*");
    expect(off(name)).toBe(true);
    expect(off(screen.getByRole("combobox", { name: "Trạng thái" }))).toBe(false);
    expect(button("Xóa ảnh 1")).toBeNull();
    expect(button("Đưa ảnh 1 ra sau")).toBeNull();
  });

  it("có catalog.update, catalog.image.delete mà thiếu catalog.status: khóa Trạng thái", async () => {
    open([...READ, "catalog.update", "catalog.image.delete"], "/x?sua=p1");
    await screen.findByLabelText("Tên*");
    expect(off(screen.getByRole("combobox", { name: "Trạng thái" }))).toBe(true);
    expect(button("Xóa ảnh 1")).toBeTruthy();
  });
});

describe("danh sách", () => {
  it("chỉ xem: không Thêm mới, không tab Đã xóa", async () => {
    open(["catalog.read"], "/x?muc=da-xoa");
    await screen.findByText("Khăn lụa");
    expect(button(/Thêm mới/u)).toBeNull();
    expect(screen.queryByRole("tab", { name: "Đã xóa" })).toBeNull();
    // Thiếu catalog.detail: tên không phải nút mở chi tiết.
    expect(button("Khăn lụa")).toBeNull();
  });

  it("có catalog.create, catalog.delete, catalog.detail: hiện đủ", async () => {
    open([...READ, "catalog.create", "catalog.delete"], "/x");
    await screen.findByText("Khăn lụa");
    expect(button(/Thêm mới/u)).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Đã xóa" })).toBeTruthy();
    expect(button("Khăn lụa")).toBeTruthy();
  });
});

describe("chi tiết sản phẩm", () => {
  it("thiếu quyền: ẩn Giá sỉ, tab Khuyến mại, Lịch sử sửa; đủ quyền thì hiện", async () => {
    open(READ, "/x?xem=p1");
    expect(await screen.findByText("Thương hiệu")).toBeTruthy();
    expect(screen.queryByText("Giá sỉ")).toBeNull();
    expect(screen.queryByRole("tab", { name: "Khuyến mại" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Lịch sử sửa" })).toBeNull();
    cleanup();
    open([...READ, "catalog.wholesale.read", "promotion.read", "catalog.log.read"], "/x?xem=p1");
    expect(await screen.findByText("Giá sỉ")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Khuyến mại" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Lịch sử sửa" })).toBeTruthy();
  });

  it("form: ô Giá sỉ, Nhà cung cấp của sản phẩm, nút thêm thương hiệu theo quyền", async () => {
    open([...READ, "catalog.update"], "/x?sua=p1");
    await screen.findByLabelText("Mã vạch");
    expect(screen.queryByLabelText("Giá sỉ")).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Nhà cung cấp của sản phẩm" })).toBeNull();
    expect(button("Thêm nhanh thương hiệu")).toBeNull();
    cleanup();
    open([...READ, "catalog.update", "catalog.wholesale.read", "inventory.read", "catalog.brand.manage"], "/x?sua=p1");
    await screen.findByLabelText("Mã vạch");
    expect(screen.getByLabelText("Giá sỉ")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Nhà cung cấp của sản phẩm" })).toBeTruthy();
    expect(button("Thêm nhanh thương hiệu")).toBeTruthy();
  });
});

it.each([
  ["Danh mục", <CategoryList key="c" />, "catalog.category.manage", "Váy"],
  ["Thuộc tính", <AttributeList key="a" />, "catalog.attribute.manage", "Chất liệu"],
  ["Thương hiệu", <BrandList key="b" />, "catalog.brand.manage", "Elimaz"],
])("màn %s: nút Thêm mới theo %s", async (_, element, key, row) => {
  open(["catalog.read", ...WRITE.filter((k) => k !== key)], "/x", element);
  await screen.findAllByText(row);
  expect(button(/Thêm mới/u)).toBeNull();
  cleanup();
  open(["catalog.read", key], "/x", element);
  await screen.findAllByText(row);
  expect(button(/Thêm mới/u)).toBeTruthy();
});
