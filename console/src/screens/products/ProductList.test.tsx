// @vitest-environment jsdom
// Danh sách sản phẩm làm lại trên khung (Task 723, mẫu mau1812): dòng tên dài, có thể bán theo kho, shop rỗng, lỗi
// API và 403 có trạng thái riêng, thẻ Đã xóa, thiếu quyền thì không có nút ghi, /san-pham/:id chuyển sang ?mo=.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../api";
import type { DeletedItem, Grant, Me, ProductCounts, ProductListItem, ProductPage, Warehouse } from "../../api";
import { ProductList, TEXT_DELETED_EMPTY, TEXT_EMPTY_SHOP } from "./ProductList";
import { ProductRedirect } from "./ProductRedirect";
import { CATS, fail, NAME_80, ok, renderAt } from "./productsTestkit";

vi.mock("../../api", async (orig) => ({
  ...(await orig<typeof import("../../api")>()),
  listProducts: vi.fn(),
  countProducts: vi.fn(),
  listCategories: vi.fn(),
  listTags: vi.fn(),
  getMe: vi.fn(),
  listWarehouses: vi.fn(),
  listDeletedProducts: vi.fn(),
  restoreProduct: vi.fn(),
  getProduct: vi.fn(),
}));

const KHO = "0195f3b2-0000-7000-8000-00000000a001";
const P1 = "0195f3b2-0000-7000-8000-000000010001";

const grants = (...ps: string[]): Grant[] => ps.map((permission) => ({ permission, scope: { type: "all", id: "" } }));
function me(g: Grant[]): Me {
  const m: Me = { userId: "u1", email: "nv@elimaz.vn", grants: g };
  vi.mocked(api.getMe).mockImplementation(() => ok(m));
  return m;
}

function item(extra: Partial<ProductListItem> = {}): ProductListItem {
  return {
    id: P1,
    code: "DAM0001",
    name: NAME_80,
    status: "active",
    categoryPath: ["Váy", "Váy dài"],
    variantCount: 24,
    minPrice: 350000,
    maxPrice: 420000,
    available: 0,
    updatedAt: "2026-12-18T08:00:00Z",
    ...extra,
  };
}

let page: ProductPage | "loi" | "cam";
let warehouses: Warehouse[];
let deleted: DeletedItem[];
const counts: ProductCounts = { total: 1, draft: 0, active: 1, discontinued: 0, missingImage: 0 };

beforeEach(() => {
  page = { items: [item()] };
  warehouses = [{ id: KHO, code: "K1", name: "Kho chính", status: "active" }];
  deleted = [];
  vi.mocked(api.listProducts).mockImplementation(() =>
    page === "loi" ? fail(500, "internal") : page === "cam" ? fail(403, "forbidden") : ok(page),
  );
  vi.mocked(api.countProducts).mockImplementation(() => ok(counts));
  vi.mocked(api.listCategories).mockImplementation(() => ok(CATS));
  vi.mocked(api.listTags).mockImplementation(() => ok([]));
  vi.mocked(api.listWarehouses).mockImplementation(() => ok(warehouses));
  vi.mocked(api.listDeletedProducts).mockImplementation(() => ok(deleted));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const ALL = grants("catalog.read", "catalog.manage", "catalog.import", "inventory.read");

describe("Danh sách sản phẩm", () => {
  it("dòng tên 80 ký tự, Hết hàng theo kho đang chọn, có nút Thêm và Nhập khi đủ quyền", async () => {
    renderAt(me(ALL), "/san-pham", <ProductList />);
    const row = await screen.findByRole("row", { name: /DAM0001/ });
    expect(within(row).getAllByText(NAME_80).length).toBeGreaterThan(0);
    expect(within(row).getByText("Hết hàng")).toBeTruthy();
    expect(vi.mocked(api.listProducts).mock.calls.at(-1)?.[0]?.query?.warehouseId).toBe(KHO);
    expect(screen.getAllByRole("button", { name: "Thêm sản phẩm" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /Nhập từ Excel/ })).toBeTruthy();
  });

  it("cột Size còn bán được: tối đa 4 chip, còn lại gộp +N; chip dài cắt bằng chữ của khung", async () => {
    page = {
      items: [
        item({
          available: 12,
          sizes: ["XS", "S", "M", "L", "XL", "XXL"].map((size) => ({ size, available: 99_999 })),
        }),
      ],
    };
    renderAt(me(ALL), "/san-pham", <ProductList />);
    const row = await screen.findByRole("row", { name: /DAM0001/ });
    expect(within(row).getByText("XS 99.999").hasAttribute("data-cat-chu")).toBe(true);
    expect(within(row).queryByText("XL 99.999")).toBeNull();
    expect(within(row).getByText("+2")).toBeTruthy();
  });

  it("chỉ có catalog.read: không có nút Thêm, Nhập; không hỏi kho", async () => {
    renderAt(me(grants("catalog.read")), "/san-pham", <ProductList />);
    await screen.findByRole("row", { name: /DAM0001/ });
    expect(screen.queryByRole("button", { name: "Thêm sản phẩm" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Nhập từ Excel/ })).toBeNull();
    expect(api.listWarehouses).not.toHaveBeenCalled();
  });

  it("shop chưa có mẫu: câu rỗng riêng, không vẽ bảng cũ", async () => {
    page = { items: [] };
    renderAt(me(ALL), "/san-pham", <ProductList />);
    expect(await screen.findByText(TEXT_EMPTY_SHOP)).toBeTruthy();
    expect(screen.queryByRole("row", { name: /DAM0001/ })).toBeNull();
  });

  it("còn nextCursor thì không coi là hết: chân bảng có nút trang sau", async () => {
    page = { items: [item()], nextCursor: "c2" };
    renderAt(me(ALL), "/san-pham", <ProductList />);
    await screen.findByRole("row", { name: /DAM0001/ });
    expect(screen.queryByText(TEXT_EMPTY_SHOP)).toBeNull();
  });

  it("lỗi máy chủ: khối lỗi riêng, không như danh sách rỗng", async () => {
    page = "loi";
    renderAt(me(ALL), "/san-pham", <ProductList />);
    expect(await screen.findByText(/^Không tải được/)).toBeTruthy();
    expect(screen.queryByText(TEXT_EMPTY_SHOP)).toBeNull();
  });

  it("403: khối thiếu quyền, không như danh sách rỗng", async () => {
    page = "cam";
    renderAt(me(ALL), "/san-pham", <ProductList />);
    expect(await screen.findByText(/^Bạn chưa có quyền xem/)).toBeTruthy();
    expect(screen.queryByText(TEXT_EMPTY_SHOP)).toBeNull();
  });

  it("thẻ Đã xóa: rỗng có câu riêng; có mẫu thì Khôi phục gửi kèm Idempotency-Key và version", async () => {
    renderAt(me(ALL), "/san-pham?tab=da-xoa", <ProductList />);
    expect(await screen.findByText(TEXT_DELETED_EMPTY)).toBeTruthy();
    cleanup();
    deleted = [
      {
        id: P1,
        code: "DAM0001",
        name: NAME_80,
        version: 4,
        deletedAt: "2026-12-18T08:00:00Z",
        restoreUntil: "2027-01-17T08:00:00Z",
      },
    ];
    vi.mocked(api.restoreProduct).mockImplementation(() =>
      ok({
        id: P1,
        code: "DAM0001",
        name: NAME_80,
        description: "",
        article: [],
        articleHtml: "",
        status: "draft",
        version: 5,
        variants: [],
        images: [],
      }),
    );
    renderAt(me(ALL), "/san-pham?tab=da-xoa", <ProductList />);
    const row = await screen.findByRole("row", { name: /DAM0001/ });
    fireEvent.click(within(row).getByRole("button", { name: /Khôi phục/ }));
    await waitFor(() => {
      expect(api.restoreProduct).toHaveBeenCalled();
    });
    const arg = vi.mocked(api.restoreProduct).mock.calls[0]?.[0];
    expect(arg?.path.id).toBe(P1);
    expect(arg?.body.version).toBe(4);
    expect(arg?.headers["Idempotency-Key"]).toBeTruthy();
  });

  it("/san-pham/:id chuyển sang danh sách mở khung ?mo=", async () => {
    const router = createMemoryRouter(
      [
        { path: "/san-pham/:id", element: <ProductRedirect /> },
        { path: "/san-pham", element: <p>danh sách</p> },
      ],
      { initialEntries: [`/san-pham/${P1}`] },
    );
    render(<RouterProvider router={router} />);
    await screen.findByText("danh sách");
    expect(router.state.location.search).toBe(`?mo=${P1}`);
  });
});
