// @vitest-environment jsdom
// Ô tìm mọi thứ (HV9, K1 Task 577): tìm đơn, khách, mẫu theo quyền; lỗi hiện riêng; không gọi API khi chưa gõ đủ.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Grant } from "../api";
import type { Screen } from "../app/nav";
import { SearchPalette, firstScreens, matchScreens } from "./SearchPalette";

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

function Where() {
  return <output aria-label="Đang ở">{useLocation().pathname}</output>;
}
function show(g: Grant[]) {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <SearchPalette open onClose={onClose} screens={SCREENS} allScreens={SCREENS} grants={g} />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onClose;
}
const box = () => screen.getByRole("combobox");
const where = () => screen.getByLabelText("Đang ở").textContent;
/** Gõ rồi Enter: Enter khi kết quả chưa theo kịp chữ gõ là "tìm ngay", không chờ 0,3 giây. */
const type = (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  fireEvent.keyDown(box(), { key: "Enter" });
};
const group = (name: string) => screen.findByRole("group", { name });
const selected = () => screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true");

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

describe("firstScreens", () => {
  it("màn đầu của mỗi mục menu, theo thứ tự", () => {
    expect(firstScreens(SCREENS).map((s) => s.path)).toEqual(["/don"]);
  });
});

describe("SearchPalette", () => {
  it("chưa gõ → nhóm Đi tới màn; không gọi API", async () => {
    show(grants("order.read"));
    expect(within(await group("Đi tới màn")).getByRole("option", { name: /Danh sách đơn/ })).toBeTruthy();
    expect(api.listOrders).not.toHaveBeenCalled();
  });

  it("gõ mã đơn → dòng đơn kèm khách và 4 số cuối SĐT; bấm thì tới /don/<id> và đóng hộp", async () => {
    const onClose = show(grants("order.read", "customer.read", "catalog.read"));
    type("DH0001236");
    const row = within(await group("Đơn hàng")).getByRole("option", { name: /DH0001236/ });
    expect(row.textContent).toContain("…4567");
    expect(api.listOrders).toHaveBeenCalledWith({ query: { q: "DH0001236", limit: 5 } });
    fireEvent.click(row);
    expect(onClose).toHaveBeenCalled();
    expect(where()).toBe("/don/o1");
  });

  it("khách và mẫu dẫn tới hồ sơ và trang sửa mẫu", async () => {
    show(grants("order.read", "customer.read", "catalog.read"));
    type("Hà");
    fireEvent.click(within(await group("Khách hàng")).getByRole("option", { name: /Trần Thị Thu Hà/ }));
    expect(where()).toBe("/khach/c1");
    cleanup();
    show(grants("catalog.read"));
    type("Áo");
    fireEvent.click(within(await group("Mẫu sản phẩm")).getByRole("option", { name: /Áo thun/ }));
    expect(where()).toBe("/san-pham/p1");
  });

  it("thiếu quyền xem màn nào thì không gọi API loại đó", async () => {
    show(grants("order.read"));
    type("Hà");
    await group("Đơn hàng");
    expect(api.listCustomers).not.toHaveBeenCalled();
    expect(api.listProducts).not.toHaveBeenCalled();
  });

  it("chưa đủ 2 ký tự → không gọi API, nhắc gõ thêm", () => {
    show(grants("order.read"));
    type("D");
    expect(screen.getByText("Gõ thêm ít nhất 2 ký tự.")).toBeTruthy();
    expect(api.listOrders).not.toHaveBeenCalled();
  });

  it("ngừng gõ 0,3 giây thì tự tìm, không cần Enter", async () => {
    show(grants("order.read"));
    fireEvent.change(box(), { target: { value: "DH0001236" } });
    expect(api.listOrders).not.toHaveBeenCalled();
    expect(within(await group("Đơn hàng")).getByRole("option", { name: /DH0001236/ })).toBeTruthy();
  });

  it("lỗi tải một loại → câu lỗi riêng, không vẽ như không có kết quả; loại khác vẫn hiện", async () => {
    api.listOrders.mockImplementation(fail);
    show(grants("order.read", "customer.read"));
    type("Hà");
    expect((await screen.findByRole("alert")).textContent).toContain("Không tìm được đơn hàng");
    expect(await group("Khách hàng")).toBeTruthy();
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
  it("H1: dòng đầu chọn sẵn; ↓ ↑ đổi dòng đang chọn, dừng ở hai đầu; Enter mở dòng đang chọn và đóng hộp", async () => {
    const onClose = show(grants("order.read", "customer.read"));
    type("Trần");
    await group("Đơn hàng");
    await group("Khách hàng");
    expect(selected()?.textContent).toContain("DH0001236");
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(selected()?.textContent).toContain("Trần Thị Thu Hà");
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(selected()?.textContent).toContain("Trần Thị Thu Hà");
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    expect(selected()?.textContent).toContain("DH0001236");
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onClose).toHaveBeenCalled();
    expect(where()).toBe("/khach/c1");
  });

  it("H1: Enter khi chữ gõ chưa có kết quả khớp thì chỉ là tìm ngay, không mở dòng cũ", async () => {
    const onClose = show(grants("order.read"));
    type("Hà");
    await group("Đơn hàng");
    fireEvent.change(box(), { target: { value: "Hàng mới" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();
    expect(api.listOrders).toHaveBeenLastCalledWith({ query: { q: "Hàng mới", limit: 5 } });
  });

  it("H1: gõ tên màn → dòng Màn hình chọn sẵn", async () => {
    show(grants("order.read"));
    type("don");
    expect(within(await group("Màn hình")).getByRole("option", { name: /Danh sách đơn/ })).toBe(selected());
  });
});
