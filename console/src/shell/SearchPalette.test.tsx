// @vitest-environment jsdom
// Ô tìm mọi thứ (HV9, K1 Task 577): tìm đơn, khách, mẫu theo quyền; lỗi hiện riêng; không gọi API khi chưa gõ đủ.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Grant } from "../api";
import type { Screen } from "../app/nav";
import { SearchPalette, matchScreens } from "./SearchPalette";

const api = vi.hoisted(() => ({ listOrders: vi.fn(), listCustomers: vi.fn(), listProducts: vi.fn() }));
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), ...api }));

const ok = (data: unknown) => Promise.resolve({ data, response: new Response("{}", { status: 200 }) });
const fail = () => Promise.resolve({ error: { error: "internal" }, response: new Response("{}", { status: 500 }) });

const scr = (path: string, label: string, permission: string): Screen => ({
  path,
  label,
  group: "Đơn hàng",
  permission,
  element: null,
});
const SCREENS = [
  scr("/don", "Danh sách đơn", "order.read"),
  scr("/khach", "Khách hàng", "customer.read"),
  scr("/san-pham", "Danh sách sản phẩm", "catalog.read"),
];
const grants = (...p: string[]): Grant[] => p.map((permission) => ({ permission, scope: { type: "all", id: "" } }));

function show(g: Grant[]) {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <SearchPalette open onClose={onClose} screens={SCREENS} allScreens={SCREENS} grants={g} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onClose;
}
const type = (text: string) => {
  const box = screen.getByRole("searchbox");
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: "Enter" });
};

beforeEach(() => {
  api.listOrders
    .mockReset()
    .mockImplementation(() =>
      ok({ items: [{ id: "o1", code: "DH0001236", customerName: "Trần Thị Thu Hà", shipPhone: "0901234567" }] }),
    );
  api.listCustomers
    .mockReset()
    .mockImplementation(() =>
      ok({ items: [{ id: "c1", code: "KH001", fullName: "Trần Thị Thu Hà", phones: [], stats: {} }] }),
    );
  api.listProducts.mockReset().mockImplementation(() => ok({ items: [{ id: "p1", code: "AO01", name: "Áo thun" }] }));
});
afterEach(cleanup);

describe("matchScreens", () => {
  it("không phân biệt dấu và hoa thường; trần 5 dòng; rỗng thì không có gì", () => {
    expect(matchScreens(SCREENS, "san pham").map((s) => s.path)).toEqual(["/san-pham"]);
    expect(matchScreens(SCREENS, "KHÁCH").map((s) => s.path)).toEqual(["/khach"]);
    expect(matchScreens(SCREENS, "  ")).toEqual([]);
  });
});

describe("SearchPalette", () => {
  it("gõ mã đơn → dòng đơn dẫn tới /don/<id>, kèm khách và 4 số cuối SĐT; đóng hộp khi bấm", async () => {
    const onClose = show(grants("order.read", "customer.read", "catalog.read"));
    type("DH0001236");
    const orders = await screen.findByRole("region", { name: "Đơn hàng" });
    const link = within(orders).getByRole("link", { name: /DH0001236/ });
    expect(link.getAttribute("href")).toBe("/don/o1");
    expect(link.textContent).toContain("…4567");
    expect(api.listOrders).toHaveBeenCalledWith({ query: { q: "DH0001236", limit: 5 } });
    fireEvent.click(link);
    expect(onClose).toHaveBeenCalled();
  });

  it("khách và mẫu dẫn tới hồ sơ và trang sửa mẫu", async () => {
    show(grants("order.read", "customer.read", "catalog.read"));
    type("Hà");
    const customers = await screen.findByRole("region", { name: "Khách hàng" });
    expect(
      within(customers)
        .getByRole("link", { name: /Trần Thị Thu Hà/ })
        .getAttribute("href"),
    ).toBe("/khach/c1");
    type("Áo");
    const products = await screen.findByRole("region", { name: "Mẫu sản phẩm" });
    expect(
      within(products)
        .getByRole("link", { name: /Áo thun/ })
        .getAttribute("href"),
    ).toBe("/san-pham/p1");
  });

  it("thiếu quyền xem màn nào thì không gọi API loại đó", async () => {
    show(grants("order.read"));
    type("Hà");
    await screen.findByRole("region", { name: "Đơn hàng" });
    expect(api.listCustomers).not.toHaveBeenCalled();
    expect(api.listProducts).not.toHaveBeenCalled();
  });

  it("chưa đủ 2 ký tự → không gọi API, nhắc gõ thêm", () => {
    show(grants("order.read"));
    type("D");
    expect(screen.getByText("Gõ thêm ít nhất 2 ký tự.")).toBeTruthy();
    expect(api.listOrders).not.toHaveBeenCalled();
  });

  it("lỗi tải một loại → câu lỗi riêng, không vẽ như không có kết quả; loại khác vẫn hiện", async () => {
    api.listOrders.mockImplementation(fail);
    show(grants("order.read", "customer.read"));
    type("Hà");
    expect((await screen.findByRole("alert")).textContent).toContain("Không tìm được đơn hàng");
    expect(await screen.findByRole("region", { name: "Khách hàng" })).toBeTruthy();
    expect(screen.queryByText(/Không thấy gì khớp/)).toBeNull();
  });

  it("không khớp gì → câu không thấy", async () => {
    api.listOrders.mockImplementation(() => ok({ items: [] }));
    show(grants("order.read"));
    type("zzzz");
    await waitFor(() => {
      expect(screen.getByText('Không thấy gì khớp "zzzz".')).toBeTruthy();
    });
  });

  // H1: ↑ ↓ chọn dòng, Enter mở, dòng đầu chọn sẵn.
  it("H1: dòng đầu chọn sẵn; ↓ ↑ đổi dòng đang chọn; Enter mở dòng đang chọn và đóng hộp", async () => {
    const onClose = show(grants("order.read", "customer.read"));
    type("Trần");
    const orders = await screen.findByRole("region", { name: "Đơn hàng" });
    const customers = await screen.findByRole("region", { name: "Khách hàng" });
    const order = within(orders).getByRole("link", { name: /DH0001236/ });
    const customer = within(customers).getByRole("link", { name: /Trần Thị Thu Hà/ });
    expect(order.getAttribute("data-active")).toBe("true");
    const box = screen.getByRole("searchbox");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(customer.getAttribute("data-active")).toBe("true");
    expect(order.getAttribute("data-active")).toBeNull();
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(customer.getAttribute("data-active")).toBe("true");
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(order.getAttribute("data-active")).toBe("true");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onClose).toHaveBeenCalled();
  });

  it("H1: Enter khi chữ gõ chưa có kết quả khớp thì chỉ là tìm ngay, không mở dòng cũ", async () => {
    const onClose = show(grants("order.read"));
    type("Hà");
    await screen.findByRole("region", { name: "Đơn hàng" });
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "Hàng mới" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("H1: gõ tên màn → dòng Màn hình chọn sẵn", () => {
    show(grants("order.read"));
    type("don");
    const row = screen.getByRole("link", { name: "Danh sách đơn" });
    expect(row.getAttribute("data-active")).toBe("true");
  });
});
