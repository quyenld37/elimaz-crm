// @vitest-environment jsdom
// Khung Sửa mẫu trong danh sách (Task 723, mẫu mau1812): lưu chỉ gửi trường đổi kèm version và Idempotency-Key,
// người khác vừa lưu → hộp Ở lại / Tải lại mẫu, thiếu quyền sửa chỉ xem, Ngừng bán hỏi lại, mẫu mới thiếu tên báo lỗi.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../api";
import type { Grant, Me, Product, ProductClassification, Variant } from "../../api";
import { NEW_ID } from "../../shared/khung";
import { ProductPanel } from "./ProductPanel";
import { CATS, fail, NAME_80, ok, renderAt } from "./productsTestkit";

vi.mock("../../api", async (orig) => ({
  ...(await orig<typeof import("../../api")>()),
  getProduct: vi.fn(),
  getProductClassification: vi.fn(),
  createProduct: vi.fn(),
  updateProduct: vi.fn(),
  addVariant: vi.fn(),
  updateVariant: vi.fn(),
  setProductClassification: vi.fn(),
  listCategories: vi.fn(),
  listTags: vi.fn(),
  listAttributes: vi.fn(),
  getMe: vi.fn(),
  listWarehouses: vi.fn(),
  listBalances: vi.fn(),
  deleteProduct: vi.fn(),
}));

const PID = "0195f3b2-0000-7000-8000-000000000001";

const grants = (...ps: string[]): Grant[] => ps.map((permission) => ({ permission, scope: { type: "all", id: "" } }));

function variant(i: number, size: string): Variant {
  return {
    id: `0195f3b2-0000-7000-8000-0000000001${String(i).padStart(2, "0")}`,
    productId: PID,
    sku: `DAM0123-${String(i)}`,
    barcode: `200000000001${String(i)}`,
    color: "Be",
    size,
    price: 350000,
    costPrice: 180000,
    status: "active",
    version: 1,
  };
}

let product: Product;
const cls: ProductClassification = { productId: PID, tagIds: [], attributeValueIds: [], version: 7 };

function setup(g: Grant[]): Me {
  const me: Me = { userId: "u1", email: "nv@elimaz.vn", grants: g };
  vi.mocked(api.getMe).mockImplementation(() => ok(me));
  vi.mocked(api.getProduct).mockImplementation(() => ok(product));
  vi.mocked(api.getProductClassification).mockImplementation(() => ok(cls));
  vi.mocked(api.listCategories).mockImplementation(() => ok(CATS));
  vi.mocked(api.listTags).mockImplementation(() => ok([]));
  vi.mocked(api.listAttributes).mockImplementation(() => ok([]));
  vi.mocked(api.listWarehouses).mockImplementation(() => ok([]));
  vi.mocked(api.listBalances).mockImplementation(() => ok({ items: [] }));
  return me;
}

beforeEach(() => {
  product = {
    id: PID,
    code: "DAM0123",
    name: NAME_80,
    description: "",
    article: [],
    articleHtml: "",
    status: "active",
    version: 7,
    variants: [variant(1, "S"), variant(2, "M")],
    images: [],
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const MANAGER = grants("catalog.read", "catalog.manage");
const panel = (id: string) => (
  <ProductPanel id={id} onDirty={() => undefined} onCreated={() => undefined} onDeleted={() => undefined} />
);
const nameBox = () => screen.findByRole("textbox", { name: "Tên sản phẩm" });
const save = () => {
  fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
};

describe("Khung Sửa mẫu", () => {
  it("đổi tên rồi Lưu: chỉ gửi tên, kèm version đã đọc và Idempotency-Key", async () => {
    vi.mocked(api.updateProduct).mockImplementation(() => ok({ ...product, name: "Đầm mới", version: 8 }));
    renderAt(setup(MANAGER), "/san-pham", panel(PID));
    fireEvent.change(await nameBox(), { target: { value: "Đầm mới" } });
    save();
    await waitFor(() => {
      expect(api.updateProduct).toHaveBeenCalledTimes(1);
    });
    const arg = vi.mocked(api.updateProduct).mock.calls[0]?.[0];
    expect(arg?.body).toEqual({ version: 7, name: "Đầm mới" });
    expect(arg?.headers["Idempotency-Key"]).toBeTruthy();
    expect(api.updateVariant).not.toHaveBeenCalled();
  });

  it("người khác vừa lưu (409 version_conflict): hộp hỏi Ở lại / Tải lại mẫu, Tải lại đọc lại mẫu", async () => {
    vi.mocked(api.updateProduct).mockImplementation(() => fail(409, "version_conflict"));
    renderAt(setup(MANAGER), "/san-pham", panel(PID));
    fireEvent.change(await nameBox(), { target: { value: "Đầm mới" } });
    save();
    const reload = await screen.findByRole("button", { name: "Tải lại mẫu" });
    expect(screen.getByRole("button", { name: "Ở lại" })).toBeTruthy();
    const before = vi.mocked(api.getProduct).mock.calls.length;
    fireEvent.click(reload);
    await waitFor(() => {
      expect(vi.mocked(api.getProduct).mock.calls.length).toBeGreaterThan(before);
    });
  });

  it("chỉ có catalog.read: báo đang xem, nút Lưu khóa, ô tên khóa, không có ⋯ Xóa mẫu", async () => {
    renderAt(setup(grants("catalog.read")), "/san-pham", panel(PID));
    expect(await screen.findByText(/^Bạn đang xem\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lưu" }).hasAttribute("disabled")).toBe(true);
    expect((await nameBox()).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "Thêm thao tác với mẫu" })).toBeNull();
  });

  it("mẫu mới bỏ trống tên: báo lỗi tại ô, không gọi createProduct", async () => {
    renderAt(setup(MANAGER), "/san-pham", panel(NEW_ID));
    await nameBox();
    save();
    await waitFor(() => {
      expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    });
    expect(api.createProduct).not.toHaveBeenCalled();
  });

  it("không tìm thấy mẫu (404): báo riêng, không vẽ form rỗng", async () => {
    const me = setup(MANAGER);
    vi.mocked(api.getProduct).mockImplementation(() => fail(404, "not_found"));
    renderAt(me, "/san-pham", panel(PID));
    expect(await screen.findByText("Không có mẫu này")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Tên sản phẩm" })).toBeNull();
  });
});
