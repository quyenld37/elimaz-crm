// @vitest-environment jsdom
// Màn Danh sách sản phẩm (kế hoạch M1 Task 50; mockup docs/mockups/m1/san-pham-danh-sach.html, trạng thái A–E):
// 0 / 1 / 200 mẫu, tên 80 ký tự, lọc, tìm không thấy, cột "Có thể bán" theo kho người xem có quyền, lỗi API.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../api";
import type {
  DeletedItem,
  Grant,
  ProductCounts,
  ListProductsData,
  Me,
  ProductListItem,
  ProductPage,
  Tag,
  Warehouse,
} from "../../api";
import { clearToasts, DialogHost, ToastHost } from "../../ui";
import { ProductList, TEXT_DELETED_EMPTY, TEXT_EMPTY_SHOP } from "./ProductList";
import { CATS, fail, NAME_80, renderAt, VAY } from "./productsTestkit";

vi.mock("../../api", async (orig) => ({
  ...(await orig<typeof import("../../api")>()),
  listProducts: vi.fn(),
  countProducts: vi.fn(),
  listCategories: vi.fn(),
  listTags: vi.fn(),
  getMe: vi.fn(),
  listWarehouses: vi.fn(),
  getProduct: vi.fn(),
  deleteProduct: vi.fn(),
  restoreProduct: vi.fn(),
  listDeletedProducts: vi.fn(),
}));

const KHO = "0195f3b2-0000-7000-8000-00000000a001";
const KHO_PHU = "0195f3b2-0000-7000-8000-00000000a002";
const KHO_CU = "0195f3b2-0000-7000-8000-00000000a003";
const HANG_MOI = "0195f3b2-0000-7000-8000-00000000d001";

const TAGS: Tag[] = [{ id: HANG_MOI, code: "moi", name: "Hàng mới" }];

function product(i: number, extra: Partial<ProductListItem> = {}): ProductListItem {
  const n = String(i).padStart(4, "0");
  return {
    id: `0195f3b2-0000-7000-8000-00000001${n}`,
    code: `DAM${n}`,
    name: `Đầm mẫu ${n}`,
    status: "active",
    categoryPath: ["Váy", "Váy dài"],
    variantCount: 2,
    minPrice: 350000,
    maxPrice: 420000,
    updatedAt: "2026-11-18T08:00:00Z",
    ...extra,
  };
}

const ok = <T,>(data: T) =>
  Promise.resolve({ data, request: new Request("http://x"), response: new Response(null, { status: 200 }) });

type Query = NonNullable<ListProductsData["query"]>;
let pages: (q: Query) => ProductPage;
let calls: Query[];
/** Kho listWarehouses trả (máy chủ đã lọc theo inventory.read). */
let warehouses: Warehouse[];
let warehouseCalls: number;
/** Số đếm của các nhãn lọc nhanh (S1) và tham số các lần đếm. */
let counts: ProductCounts;
/** Mẫu trong thẻ Đã xóa. */
let deletedRows: DeletedItem[] = [];
let countCalls: { warehouseId?: string }[];
/** Như Chủ, Quản lý: catalog.read và inventory.read toàn shop. */
const READ_ALL_STOCK: Grant[] = ["catalog.read", "inventory.read"].map((permission) => ({
  permission,
  scope: { type: "all", id: "" },
}));

function mockApi(grants: Grant[] = [{ permission: "catalog.read", scope: { type: "all", id: "" } }]) {
  calls = [];
  vi.mocked(api.listProducts).mockImplementation((opts) => {
    const q = opts?.query ?? {};
    calls.push(q);
    return ok(pages(q));
  });
  vi.mocked(api.listCategories).mockImplementation(() => ok(CATS));
  vi.mocked(api.listTags).mockImplementation(() => ok(TAGS));
  countCalls = [];
  vi.mocked(api.listDeletedProducts).mockImplementation(() => ok(deletedRows));
  vi.mocked(api.countProducts).mockImplementation((opts) => {
    countCalls.push(opts?.query ?? {});
    return ok(counts);
  });
  warehouseCalls = 0;
  vi.mocked(api.listWarehouses).mockImplementation(() => {
    warehouseCalls++;
    return ok(warehouses);
  });
  const me: Me = { userId: "u1", email: "lan@elimaz.vn", grants };
  vi.mocked(api.getMe).mockImplementation(() => ok(me));
  return me;
}

const MANAGE_GRANTS: Grant[] = ["catalog.read", "catalog.manage"].map((permission) => ({
  permission,
  scope: { type: "all", id: "" },
}));

function renderList(me: Me, path = "/san-pham") {
  return renderAt(
    me,
    path,
    <>
      <ProductList />
      <DialogHost />
      <ToastHost />
    </>,
  );
}

beforeEach(() => {
  counts = { total: 200, active: 172, draft: 15, discontinued: 13, missingImage: 4 };
  deletedRows = [];
  pages = () => ({ items: [] });
  warehouses = [{ id: KHO, code: "MAIN", name: "Kho chính", status: "active" }];
});
afterEach(() => {
  cleanup();
  clearToasts(); // toast là trạng thái chung của tiến trình: test sau không thấy toast của test trước
  vi.useRealTimers();
});

describe("ProductList", () => {
  it("0 mẫu, không lọc → Chưa có mẫu nào, nút Nhập Excel và Thêm mẫu", async () => {
    renderList(mockApi(MANAGE_GRANTS));
    expect(await screen.findByRole("heading", { name: TEXT_EMPTY_SHOP })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getAllByRole("link", { name: "Thêm mẫu" }).length).toBe(2);
    expect(screen.getAllByRole("link", { name: "Nhập Excel" }).at(0)?.getAttribute("href")).toBe("/nhap-excel");
  });

  it("đúng 1 mẫu → một dòng, Hết danh sách, liên kết sang trang sửa", async () => {
    pages = () => ({ items: [product(1, { minPrice: 390000, maxPrice: 390000 })] });
    renderList(mockApi());
    const row = (await screen.findByText("DAM0001")).closest("tr");
    expect(row).not.toBeNull();
    const r = within(row as HTMLElement);
    expect(r.getByText("Đầm mẫu 0001")).toBeTruthy();
    expect(r.getByText("Váy › Váy dài")).toBeTruthy();
    expect(r.getByText("390.000 ₫")).toBeTruthy();
    expect(r.queryByText("Đang bán")).toBeNull();
    expect(r.getByRole("link").getAttribute("href")).toBe(`/san-pham/${product(1).id}`);
    expect(screen.getByText("1 mẫu")).toBeTruthy();
    expect(calls[0]).toEqual({ limit: 50 });
  });

  it("200 mẫu: trang 1 có 50 dòng; Sau gửi con trỏ, sang trang 2 (50 dòng khác)", async () => {
    const all = Array.from({ length: 200 }, (_, i) => product(i + 1));
    pages = (q) => {
      const start = q.cursor === undefined ? 0 : Number(q.cursor);
      const end = start + 50;
      return { items: all.slice(start, end), ...(end < all.length ? { nextCursor: String(end) } : {}) };
    };
    renderList(mockApi());
    await screen.findByText("DAM0001");
    expect(screen.getAllByRole("row").length - 1).toBe(50); // trừ dòng tiêu đề
    expect(screen.getByText("Trang 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sau" }));
    await screen.findByText("Trang 2");
    expect(screen.getAllByRole("row").length - 1).toBe(50);
    expect(calls[1]).toEqual({ limit: 50, cursor: "50" });
  });

  it("tên 80 ký tự giữ nguyên chữ, ô tên cắt một dòng bằng CSS (p-name)", async () => {
    expect(NAME_80.length).toBe(80);
    pages = () => ({ items: [product(1, { name: NAME_80 })] });
    renderList(mockApi());
    const name = await screen.findByText(NAME_80);
    expect(name.className).toContain("p-name");
    expect(name.closest("td")).not.toBeNull();
  });

  it("ảnh bìa: chưa có ảnh, ảnh bị mất, ảnh sẵn có", async () => {
    pages = () => ({
      items: [
        product(1),
        product(2, { cover: { imageId: "i2", status: "lost" } }),
        product(3, {
          cover: { imageId: "i3", status: "ready", variants: [{ width: 160, format: "jpeg", url: "/f/a.jpeg" }] },
        }),
      ],
    });
    const { container } = renderList(mockApi());
    expect(await screen.findByRole("img", { name: "Đầm mẫu 0001 (chưa có ảnh)" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Đầm mẫu 0002 (ảnh mất)" })).toBeTruthy();
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/f/a.jpeg");
  });

  it("trạng thái: đang nhập và ngừng bán có chip; đang bán không có chip", async () => {
    pages = () => ({
      items: [product(1, { status: "draft" }), product(2, { status: "discontinued" }), product(3)],
    });
    renderList(mockApi());
    expect(await screen.findByText("Nháp · ẩn với khách")).toBeTruthy();
    expect(within(screen.getByRole("table")).getByText("Ngừng bán")).toBeTruthy();
    expect(within(screen.getByRole("table")).queryByText("Đang bán")).toBeNull();
  });

  it("cột Bán 30 ngày luôn có; Size còn bán được chỉ có khi tính theo kho (ô size hết gạch, ≤ 2 viền đỏ)", async () => {
    pages = () => ({
      items: [
        product(1, {
          sold30d: 38,
          colorCount: 2,
          sizes: [
            { size: "S", available: 12 },
            { size: "M", available: 2 },
            { size: "L", available: 0 },
          ],
        }),
      ],
    });
    renderList(mockApi(READ_ALL_STOCK));
    expect(await screen.findByRole("columnheader", { name: "Size còn bán được" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Bán 30 ngày" })).toBeTruthy();
    const row = screen.getByText("DAM0001").closest("tr") as HTMLElement;
    expect(within(row).getByText("38")).toBeTruthy();
    expect(within(row).getByText("S 12").className).toContain("pl-size-ok");
    expect(within(row).getByText("M 2").className).toContain("pl-size-low");
    expect(within(row).getByText("L").className).toContain("pl-size-out");
    expect(within(row).getByText("2 màu")).toBeTruthy();
    cleanup();
    renderList(mockApi());
    await screen.findByRole("columnheader", { name: "Bán 30 ngày" });
    expect(screen.queryByRole("columnheader", { name: "Size còn bán được" })).toBeNull();
  });

  it("Lưới ảnh: nút chuyển Bảng / Lưới ảnh, ô lưới có ảnh to và liên kết sang trang sửa; đặt trên URL", async () => {
    pages = () => ({
      items: [
        product(1, {
          cover: {
            imageId: "i1",
            status: "ready",
            variants: [
              { width: 160, format: "jpeg", url: "/f/160.jpeg" },
              { width: 480, format: "jpeg", url: "/f/480.jpeg" },
            ],
          },
        }),
        product(2),
      ],
    });
    const { container } = renderList(mockApi());
    await screen.findByText("DAM0001");
    fireEvent.click(screen.getByRole("radio", { name: "Lưới ảnh" }));
    const grid = await screen.findByRole("list", { name: "Sản phẩm dạng lưới ảnh" });
    expect(screen.queryByRole("table")).toBeNull();
    expect(within(grid).getAllByRole("listitem")).toHaveLength(2);
    expect(container.querySelector(".pl-grid img")?.getAttribute("src")).toBe("/f/480.jpeg");
    expect(within(grid).getAllByRole("link")[0]?.getAttribute("href")).toBe(`/san-pham/${product(1).id}`);
    fireEvent.click(screen.getByRole("radio", { name: "Bảng" }));
    expect(await screen.findByRole("table", { name: "Sản phẩm" })).toBeTruthy();
  });

  it("S3: ô lưới có ⋯ với Mở mẫu, Xóa…; không còn câu 'chuyển sang Bảng'", async () => {
    pages = () => ({ items: [product(1)] });
    renderList(mockApi(MANAGE_GRANTS), "/san-pham?xem=luoi");
    const grid = await screen.findByRole("list", { name: "Sản phẩm dạng lưới ảnh" });
    fireEvent.click(within(grid).getByRole("button", { name: "Thao tác với mẫu DAM0001" }));
    expect(screen.getByRole("menuitem", { name: "Mở mẫu" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Xóa…" })).toBeTruthy();
    expect(screen.queryByText(/chuyển sang Bảng/)).toBeNull();
  });

  it("Ô lọc Trạng thái: Đang dùng và Đã xóa kèm số mẫu đã xóa", async () => {
    pages = () => ({ items: [product(1)] });
    const gone: DeletedItem = {
      id: "0195f3b2-0000-7000-8000-00000009a002",
      code: "AO0333",
      name: "Áo thun basic",
      version: 2,
      deletedAt: "2026-11-02T03:00:00Z",
      restoreUntil: "2026-12-02T03:00:00Z",
    };
    const me = mockApi();
    deletedRows = [gone];
    renderList(me);
    await screen.findByText("DAM0001");
    const status = within(screen.getByRole("combobox", { name: "Trạng thái" }));
    expect(status.getByRole("option", { name: "Đang dùng" })).toBeTruthy();
    expect(await status.findByRole("option", { name: "Đã xóa · 1" })).toBeTruthy();
  });

  it("mở bằng ?xem=luoi → lưới ảnh; lưới trống có câu trống", async () => {
    pages = () => ({ items: [] });
    renderList(mockApi(), "/san-pham?xem=luoi");
    expect(await screen.findByRole("heading", { name: TEXT_EMPTY_SHOP })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Sản phẩm dạng lưới ảnh" })).toBeNull();
  });

  it("không có inventory.read → không gọi listWarehouses (máy chủ trả 403), không ô chọn kho, không cột", async () => {
    pages = () => ({ items: [product(1)] });
    renderList(mockApi());
    await screen.findByText("DAM0001");
    expect(screen.queryByRole("columnheader", { name: "Có thể bán" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Kho tính có thể bán" })).toBeNull();
    expect(calls.at(0)?.warehouseId).toBeUndefined();
    expect(warehouseCalls).toBe(0);
  });

  // E-07 (review độc lập M1): Chủ, Quản lý, vai trò gán toàn shop có inventory.read toàn shop; máy chủ cho họ đọc mọi
  // kho (listWarehouses), nên màn phải có ô chọn kho và cột Có thể bán.
  it("inventory.read toàn shop → ô chọn các kho đang dùng API trả (tên kho), gửi warehouseId kho đầu một lần", async () => {
    warehouses = [
      { id: KHO, code: "MAIN", name: "Kho chính", status: "active" },
      { id: KHO_CU, code: "OLD", name: "Kho cũ", status: "closed" },
      { id: KHO_PHU, code: "SUB", name: "Kho phụ", status: "active" },
    ];
    pages = () => ({ items: [product(1, { available: 46 })] });
    renderList(mockApi(READ_ALL_STOCK));
    expect(await screen.findByRole("columnheader", { name: "Có thể bán" })).toBeTruthy();
    const box = screen.getByRole("combobox", { name: "Kho tính có thể bán" });
    expect(
      within(box)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Kho chính", "Kho phụ"]);
    // Chờ danh sách kho rồi mới gọi listProducts: không có lần gọi thừa không kèm kho.
    expect(calls).toEqual([{ limit: 50, warehouseId: KHO }]);
    fireEvent.change(box, { target: { value: KHO_PHU } });
    await waitFor(() => {
      expect(calls.at(-1)).toEqual({ limit: 50, warehouseId: KHO_PHU });
    });
  });

  it("có inventory.read nhưng API trả 0 kho → không ô chọn kho, không cột", async () => {
    warehouses = [];
    pages = () => ({ items: [product(1)] });
    renderList(mockApi(READ_ALL_STOCK));
    await screen.findByText("DAM0001");
    expect(screen.queryByRole("combobox", { name: "Kho tính có thể bán" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Có thể bán" })).toBeNull();
    expect(calls.at(0)?.warehouseId).toBeUndefined();
  });

  it("inventory.read theo kho → gửi warehouseId; âm hiện đỏ kèm câu thiếu, 0 hiện Hết hàng", async () => {
    pages = () => ({
      items: [product(1, { available: -2 }), product(2, { available: 0 }), product(3, { available: 46 })],
    });
    renderList(
      mockApi([
        { permission: "catalog.read", scope: { type: "all", id: "" } },
        { permission: "inventory.read", scope: { type: "warehouse", id: KHO } },
      ]),
    );
    expect(await screen.findByText("Thiếu 2 so với phần giữ")).toBeTruthy();
    expect(screen.getByText("−2").closest(".err-text")).not.toBeNull();
    expect(within(screen.getByRole("table")).getByText("Hết hàng")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Có thể bán" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Kho chính" })).toBeTruthy();
    expect(calls[0]).toEqual({ limit: 50, warehouseId: KHO });
  });

  it("lọc danh mục, nhãn → gửi đúng tham số, có chip bỏ lọc và Bỏ mọi bộ lọc", async () => {
    pages = () => ({ items: [product(1)] });
    renderList(mockApi());
    await screen.findByText("DAM0001");
    await screen.findByRole("option", { name: "Váy" });
    fireEvent.change(screen.getByRole("combobox", { name: "Danh mục" }), { target: { value: VAY } });
    fireEvent.change(screen.getByRole("combobox", { name: "Nhãn" }), { target: { value: HANG_MOI } });
    await waitFor(() => {
      expect(calls.at(-1)).toEqual({ limit: 50, categoryId: VAY, tagId: HANG_MOI });
    });
    expect(screen.getByText("Danh mục: Váy")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ lọc Danh mục: Váy" }));
    await waitFor(() => {
      expect(calls.at(-1)).toEqual({ limit: 50, tagId: HANG_MOI });
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Danh mục" }), { target: { value: VAY } });
    fireEvent.click(await screen.findByRole("button", { name: "Bỏ mọi bộ lọc" }));
    await waitFor(() => {
      expect(calls.at(-1)).toEqual({ limit: 50 });
    });
    expect(screen.queryByRole("button", { name: "Bỏ mọi bộ lọc" })).toBeNull();
  });

  it("S1: nhãn lọc nhanh có số thay ô Trạng thái; bấm nhãn gửi đúng tham số", async () => {
    warehouses = [{ id: KHO, code: "MAIN", name: "Kho chính", status: "active" }];
    counts = { ...counts, stock: { lowStock: 14, outOfStock: 9, shortage: 2 } };
    pages = () => ({ items: [product(1)] });
    renderList(mockApi(READ_ALL_STOCK));
    await screen.findByText("DAM0001");
    // Ô Trạng thái nay chỉ có Đang dùng / Đã xóa; trạng thái tồn kho nằm ở nhãn lọc nhanh.
    expect(
      within(screen.getByRole("combobox", { name: "Trạng thái" })).queryByRole("option", { name: /Sắp hết/ }),
    ).toBeNull();
    const quick = within(await screen.findByRole("tablist", { name: "Lọc nhanh" }));
    await waitFor(() => {
      expect(quick.getByRole("tab", { name: /Sắp hết\s*14/ })).toBeTruthy();
    });
    expect(quick.getByRole("tab", { name: /Thiếu so với phần giữ\s*2/ })).toBeTruthy();
    expect(quick.getByRole("tab", { name: /Thiếu ảnh\s*4/ })).toBeTruthy();
    expect(countCalls.at(-1)).toEqual({ warehouseId: KHO });
    const tab = async (name: RegExp, want: Query) => {
      fireEvent.click(quick.getByRole("tab", { name }));
      await waitFor(() => {
        expect(calls.at(-1)).toEqual(want);
      });
    };
    await tab(/Đang bán/, { limit: 50, status: ["active"], warehouseId: KHO });
    await tab(/Nháp/, { limit: 50, status: ["draft"], warehouseId: KHO });
    await tab(/Sắp hết/, { limit: 50, stock: "low", warehouseId: KHO });
    await tab(/Hết hàng/, { limit: 50, stock: "out", warehouseId: KHO });
    await tab(/Thiếu so với phần giữ/, { limit: 50, stock: "shortage", warehouseId: KHO });
    await tab(/Thiếu ảnh/, { limit: 50, missingImage: true, warehouseId: KHO });
    await tab(/Tất cả/, { limit: 50, warehouseId: KHO });
  });

  it("S1: không có kho thì không có ba nhãn theo tồn; ?loc=sap-het bị bỏ", async () => {
    pages = () => ({ items: [product(1)] });
    renderList(mockApi(), "/san-pham?loc=sap-het");
    await screen.findByText("DAM0001");
    const quick = within(screen.getByRole("tablist", { name: "Lọc nhanh" }));
    expect(quick.queryByRole("tab", { name: /Sắp hết/ })).toBeNull();
    expect(quick.getByRole("tab", { name: /Thiếu ảnh/ })).toBeTruthy();
    expect(calls[0]).toEqual({ limit: 50 });
    expect(countCalls[0]).toEqual({});
  });

  it("S1: đếm lỗi thì nhãn không vẽ số, có Thử lại, danh sách vẫn tải", async () => {
    pages = () => ({ items: [product(1)] });
    const me = mockApi();
    vi.mocked(api.countProducts).mockImplementation(() => fail(500, "internal"));
    renderList(me);
    await screen.findByText("DAM0001");
    expect(await screen.findByRole("button", { name: "Thử lại" })).toBeTruthy();
    expect(
      within(screen.getByRole("tablist", { name: "Lọc nhanh" })).getByRole("tab", { name: "Thiếu ảnh" }),
    ).toBeTruthy();
  });

  it("tìm chờ 300 ms rồi gửi; không thấy → câu của trạng thái E", async () => {
    pages = (q) => (q.q === undefined ? { items: [product(1)] } : { items: [] });
    renderList(mockApi(), `/san-pham?loc=dang-ban&category=${VAY}`);
    await screen.findByText("DAM0001");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(screen.getByRole("searchbox", { name: "Tìm sản phẩm" }), { target: { value: "đầm nhung" } });
    expect(calls.some((c) => c.q !== undefined)).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(await screen.findByRole("heading", { name: "Không có kết quả nào khớp" })).toBeTruthy();
    expect(screen.getByText("Đang lọc: Đang bán, danh mục Váy.")).toBeTruthy();
    expect(calls.at(-1)).toEqual({ limit: 50, q: "đầm nhung", status: ["active"], categoryId: VAY });
  });

  it("API lỗi → hộp báo bằng câu tiếng Việt", async () => {
    mockApi();
    vi.mocked(api.listProducts).mockImplementation(() =>
      Promise.resolve({
        data: undefined,
        error: { error: "forbidden", request_id: "r1" },
        request: new Request("http://x"),
        response: new Response(null, { status: 403 }),
      }),
    );
    renderList({ userId: "u1", email: "lan@elimaz.vn", grants: [] });
    expect((await screen.findByRole("alert")).textContent).toContain("Bạn chưa được cấp quyền làm việc này");
  });
});

describe("Nút Xuất danh sách sản phẩm (Task 241, M6-18; hành vi (d); mockup nut-xuat.html trạng thái C)", () => {
  const all = (permission: string): Grant => ({ permission, scope: { type: "all", id: "" } });

  it("S2: có report.inventory.read và report.export toàn shop: mục trong nút ⋯ đầu trang mở hộp xuất; đầu trang không còn nút xuất riêng", async () => {
    const me = mockApi([
      all("catalog.read"),
      all("catalog.manage"),
      all("report.inventory.read"),
      all("report.export"),
    ]);
    renderList(me);
    await screen.findByRole("heading", { name: TEXT_EMPTY_SHOP });
    expect(screen.queryByRole("button", { name: "Xuất danh sách sản phẩm" })).toBeNull();
    const head = screen.getByRole("heading", { level: 1, name: "Sản phẩm" }).closest("header");
    if (!head) throw new Error("thiếu đầu trang");
    fireEvent.click(within(head).getByRole("button", { name: "Thao tác khác" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Xuất danh sách sản phẩm…" }));
    expect(await screen.findByRole("dialog", { name: "Xuất danh sách sản phẩm" })).toBeTruthy();
  });

  it("thiếu report.export hoặc report.inventory.read: không có nút", async () => {
    renderList(mockApi([all("catalog.read"), all("report.inventory.read")]));
    await screen.findByRole("heading", { name: TEXT_EMPTY_SHOP });
    expect(screen.queryByRole("button", { name: "Thao tác khác" })).toBeNull();
    cleanup();
    renderList(mockApi([all("catalog.read"), all("report.export")]));
    await screen.findByRole("heading", { name: TEXT_EMPTY_SHOP });
    expect(screen.queryByRole("button", { name: "Thao tác khác" })).toBeNull();
  });
});

describe("Xóa mềm mẫu và thẻ Đã xóa (Task 570 backend, Task 572, HV23)", () => {
  const MANAGE: Grant[] = ["catalog.read", "catalog.manage"].map((permission) => ({
    permission,
    scope: { type: "all", id: "" },
  }));
  const GONE: DeletedItem = {
    id: "0195f3b2-0000-7000-8000-00000009a001",
    code: "DAM0900",
    name: "Đầm đã xóa",
    version: 7,
    deletedAt: "2026-11-29T03:00:00Z",
    restoreUntil: "2026-12-29T03:00:00Z",
  };

  function mockWrites() {
    deletedRows = [GONE];
    vi.mocked(api.getProduct).mockImplementation(() => ok({ id: product(1).id, version: 4 } as never));
    vi.mocked(api.deleteProduct).mockImplementation((o) =>
      ok({
        id: o.path.id,
        code: "DAM0001",
        name: "Đầm mẫu 0001",
        version: 5,
        deletedAt: "2026-11-29T03:00:00Z",
        restoreUntil: "2026-12-29T03:00:00Z",
      }),
    );
    vi.mocked(api.restoreProduct).mockImplementation(() => ok({ id: product(1).id } as never));
  }
  /** Dựng danh sách một mẫu với quyền ghi và các lệnh ghi giả. */
  const openList = async () => {
    pages = () => ({ items: [product(1)] });
    const me = mockApi(MANAGE);
    mockWrites();
    renderList(me);
    await screen.findByText("DAM0001");
  };
  const openMenu = (code: string, item: string) => {
    const row = screen.getByText(code).closest("tr") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: `Thao tác với mẫu ${code}` }));
    fireEvent.click(screen.getByRole("menuitem", { name: item }));
  };

  it("xóa: hộp nêu khôi phục 30 ngày, đọc version rồi gửi kèm khóa chống trùng, toast Hoàn tác khôi phục bằng version mới", async () => {
    await openList();
    openMenu("DAM0001", "Xóa…");
    const dlg = within(await screen.findByRole("alertdialog", { name: "Xóa mẫu DAM0001?" }));
    expect(dlg.getByText(/khôi phục được trong 30 ngày/)).toBeTruthy();
    fireEvent.click(dlg.getByRole("button", { name: "Xóa mẫu" }));
    await waitFor(() => {
      expect(api.deleteProduct).toHaveBeenCalled();
    });
    const call = vi.mocked(api.deleteProduct).mock.calls[0]?.[0];
    expect(call?.body).toEqual({ version: 4 });
    expect(call?.headers["Idempotency-Key"]).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Hoàn tác" }));
    await waitFor(() => {
      expect(api.restoreProduct).toHaveBeenCalled();
    });
    expect(vi.mocked(api.restoreProduct).mock.calls[0]?.[0].body).toEqual({ version: 5 });
  });

  it("Không xóa: không gọi máy chủ", async () => {
    await openList();
    openMenu("DAM0001", "Xóa…");
    fireEvent.click(
      within(await screen.findByRole("alertdialog", { name: "Xóa mẫu DAM0001?" })).getByRole("button", {
        name: "Không xóa",
      }),
    );
    expect(api.deleteProduct).not.toHaveBeenCalled();
  });

  /** Xóa mẫu DAM0001 qua menu ⋯ và bấm "Xóa mẫu" trong hộp xác nhận. */
  const confirmDeleteOne = async (override: () => void) => {
    await openList();
    override();
    openMenu("DAM0001", "Xóa…");
    fireEvent.click(
      within(await screen.findByRole("alertdialog", { name: "Xóa mẫu DAM0001?" })).getByRole("button", {
        name: "Xóa mẫu",
      }),
    );
  };

  it("lỗi tạm (retry_later) → gửi lại CÙNG khóa và CÙNG version, chỉ đọc mẫu một lần", async () => {
    await confirmDeleteOne(() => {
      const ok200 = vi.mocked(api.deleteProduct).getMockImplementation();
      let n = 0;
      vi.mocked(api.deleteProduct).mockImplementation((o) => {
        n++;
        return n === 1 || ok200 === undefined ? fail(503, "retry_later") : ok200(o);
      });
    });
    await waitFor(
      () => {
        expect(api.deleteProduct).toHaveBeenCalledTimes(2);
      },
      { timeout: 4000 },
    );
    const [a, b] = vi.mocked(api.deleteProduct).mock.calls.map((c) => c[0]);
    expect(a?.headers["Idempotency-Key"]).toBe(b?.headers["Idempotency-Key"]);
    expect(a?.body).toEqual(b?.body);
    expect(api.getProduct).toHaveBeenCalledTimes(1);
  });

  it("người khác vừa sửa mẫu (409 version_conflict) → báo bằng câu tiếng Việt, không có Hoàn tác", async () => {
    await confirmDeleteOne(() => {
      vi.mocked(api.deleteProduct).mockImplementation(() => fail(409, "version_conflict"));
    });
    expect(await screen.findByText(/Người khác vừa sửa mục này/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Hoàn tác" })).toBeNull();
  });

  it("không đọc được mẫu (404) → báo lỗi, không gọi lệnh xóa", async () => {
    await confirmDeleteOne(() => {
      vi.mocked(api.getProduct).mockImplementation(() => fail(404, "not_found"));
    });
    expect(await screen.findByText("Không tìm thấy, có thể đã bị xóa")).toBeTruthy();
    expect(api.deleteProduct).not.toHaveBeenCalled();
  });

  it("không có catalog.manage: menu dòng chỉ có Mở mẫu (không Xóa), đầu trang không có Thêm mẫu, Nhập Excel", async () => {
    pages = () => ({ items: [product(1)] });
    renderList(mockApi());
    await screen.findByText("DAM0001");
    fireEvent.click(screen.getByRole("button", { name: "Thao tác với mẫu DAM0001" }));
    expect(screen.getByRole("menuitem", { name: "Mở mẫu" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Xóa…" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Thêm mẫu" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Nhập Excel" })).toBeNull();
  });

  it("thẻ Đã xóa: liệt kê mẫu, ngày hết hạn khôi phục; Khôi phục gửi version của mục; trống có câu riêng", async () => {
    await openList();
    fireEvent.change(screen.getByRole("combobox", { name: "Trạng thái" }), { target: { value: "deleted" } });
    expect(await screen.findByText("DAM0900")).toBeTruthy();
    expect(screen.getByText("Xóa ngày 29/11, khôi phục được tới 29/12")).toBeTruthy();
    openMenu("DAM0900", "Khôi phục");
    await waitFor(() => {
      expect(api.restoreProduct).toHaveBeenCalled();
    });
    expect(vi.mocked(api.restoreProduct).mock.calls[0]?.[0].body).toEqual({ version: 7 });
  });

  it("mở bằng ?tab=da-xoa; thẻ rỗng nói chưa có mẫu nào bị xóa", async () => {
    mockWrites();
    deletedRows = [];
    renderList(mockApi(MANAGE), "/san-pham?tab=da-xoa");
    expect(await screen.findByRole("heading", { name: TEXT_DELETED_EMPTY })).toBeTruthy();
  });
});
