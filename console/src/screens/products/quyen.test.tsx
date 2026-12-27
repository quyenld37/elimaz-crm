// @vitest-environment jsdom
// Thiếu từng khóa thì ẩn (hay khóa sẵn) đúng phần máy chủ sẽ từ chối.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { AttributeList } from "./AttributeList";
import { CategoryList } from "./CategoryList";
import { ProductList } from "./ProductList";
import { productRights } from "./productRights";
import { stubBrowser } from "./productsTestkit";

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

const PRODUCT = {
  id: "p1",
  code: "EA27.001",
  name: "Khăn lụa",
  slug: "khan-lua",
  status: "active",
  description: "",
  article: [],
  articleHtml: "",
  version: 1,
  images: [{ id: "i1", fileId: "f1", position: 0 }],
  variants: [
    {
      id: "v1",
      sku: "EA27.001-01",
      barcode: "893",
      color: "Đen",
      size: "S",
      price: 199000,
      status: "active",
      version: 1,
    },
  ],
};

beforeEach(() => {
  stubBrowser();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(permissions: readonly string[], path: string, element = <ProductList />) {
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const url = new URL(req.url);
      const at = url.pathname.replace("/api/v1", "");
      if (at === "/me")
        return Promise.resolve(
          meReply(permissions.map((permission) => ({ permission, scope: { type: "all" as const, id: "" } }))),
        );
      if (at === "/catalog/products") return Promise.resolve(reply({ total: 1, items: [PRODUCT] }));
      if (at === "/catalog/products/p1") return Promise.resolve(reply(PRODUCT));
      if (at === "/catalog/products/p1/classification")
        return Promise.resolve(reply({ productId: "p1", version: 1, attributeValueIds: [], tagIds: [] }));
      if (at === "/catalog/categories")
        return Promise.resolve(
          reply([{ id: "c1", name: "Váy", slug: "vay", depth: 0, position: 1, status: "active", version: 1 }]),
        );
      if (at === "/catalog/attributes")
        return Promise.resolve(
          reply([
            { id: "a1", name: "Chất liệu", code: "chat-lieu", position: 1, version: 1, productCount: 0, values: [] },
          ]),
        );
      return Promise.resolve(reply([]));
    }),
  );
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

it.each([
  ["Danh mục", <CategoryList key="c" />, "catalog.category.manage", "Váy"],
  ["Thuộc tính", <AttributeList key="a" />, "catalog.attribute.manage", "Chất liệu"],
])("màn %s: nút Thêm mới theo %s", async (_, element, key, row) => {
  open(["catalog.read", ...WRITE.filter((k) => k !== key)], "/x", element);
  await screen.findAllByText(row);
  expect(button(/Thêm mới/u)).toBeNull();
  cleanup();
  open(["catalog.read", key], "/x", element);
  await screen.findAllByText(row);
  expect(button(/Thêm mới/u)).toBeTruthy();
});
