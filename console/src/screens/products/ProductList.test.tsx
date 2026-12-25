// @vitest-environment jsdom
// Danh sách nối client sinh: gửi đúng tham số, và thiếu quyền xem giá thì không có cột Giá vốn (không hiện 0).
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listProducts, type Me } from "../../api";
import { ProductList } from "./ProductList";
import { ok, renderAt } from "./productsTestkit";

vi.mock("../../api", async (original) => ({
  ...(await original()),
  listProducts: vi.fn(),
  listCategories: vi.fn(() => Promise.resolve({ data: [], response: new Response() })),
}));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  Element.prototype.scrollTo = vi.fn();
  vi.mocked(listProducts).mockImplementation(() =>
    ok({
      total: 1,
      items: [
        {
          id: "p1",
          code: "EA27.001",
          name: "Khăn lụa",
          status: "out_of_stock",
          categoryPath: [],
          variantCount: 1,
          updatedAt: "2026-12-24T00:00:00Z",
          variants: [
            { id: "v1", sku: "EA27.001-01", barcode: "893", color: "Đen", size: "S", price: 199000, status: "active" },
          ],
        },
      ],
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const me = (permissions: string[]): Me => ({
  userId: "u1",
  email: "nv@example.test",
  grants: permissions.map((permission) => ({ permission, scope: { type: "all", id: "" } })),
});

it.each([
  [["catalog.read", "catalog.cost.read"], 1],
  [["catalog.read"], 0],
])("quyền %j: số cột Giá vốn là %i", async (permissions, columns) => {
  renderAt(me(permissions), "/san-pham", <ProductList />);
  await screen.findByText("Khăn lụa");
  expect(screen.queryAllByRole("columnheader", { name: /Giá vốn/ })).toHaveLength(columns);
  expect(screen.getAllByText("Hết hàng").length).toBeGreaterThan(0);
  expect(listProducts).toHaveBeenCalledWith({ query: { include: "variants", limit: 50 } });
});
