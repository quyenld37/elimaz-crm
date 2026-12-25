// @vitest-environment jsdom
// Quyền theo docs/quyen.md: Bán hàng chỉ xem phiếu (không giá nhập, không nút tạo, sửa, xóa); Kho lập phiếu và thấy giá.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { khoGia } from "../../../qa/fakeKho.ts";
import { view } from "../../../qa/fakeSanPhamList.ts";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { screens } from "./route";

const BAN_HANG = ["inventory.read", "catalog.read", "order.read", "customer.read"];
const KHO = [...BAN_HANG, "catalog.cost.read", "inventory.documents.create", "inventory.documents.post"];

beforeEach(() => {
  // Màn máy tính (1600 px): bảng đủ cột.
  vi.stubGlobal("innerWidth", 1600);
  Element.prototype.scrollTo = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal(
    "ResizeObserver",
    vi.fn(function () {
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    }),
  );
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  cleanup();
  view.gia = true;
  vi.unstubAllGlobals();
});

function asRole(permissions: string[], path: string) {
  view.gia = permissions.includes("catalog.cost.read");
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const url = new URL(req.url);
      if (url.pathname === "/api/v1/me")
        return Promise.resolve(
          meReply(permissions.map((permission) => ({ permission, scope: { type: "all" as const, id: "" } }))),
        );
      const r = khoGia(req.method, url);
      return Promise.resolve(r === undefined ? reply([]) : reply(r.body, r.status));
    }),
  );
  renderScreens(screens, path);
}

/** Mở menu của phiếu lập tay đầu tiên, trả tên các việc trong đó. */
async function rowActions() {
  const [menu] = await screen.findAllByRole("button", { name: /^Thao tác với P/u });
  if (menu === undefined) throw new Error("không có dòng phiếu");
  fireEvent.keyDown(menu, { key: "Enter" });
  return (await screen.findAllByRole("menuitem")).map((m) => m.textContent);
}
const addButton = () => screen.queryByRole("button", { name: /Thêm mới/u });

it("Bán hàng: xem được phiếu, không có nút tạo, sửa, xóa", async () => {
  asRole(BAN_HANG, "/kho/phieu?kieu=supplier");
  await screen.findAllByRole("button", { name: /^Thao tác với P/u });
  expect(addButton()).toBeNull();
  expect((await rowActions()).join()).not.toMatch(/Sửa|Xóa/u);
});

it("Kho: có nút tạo, sửa, xóa", async () => {
  asRole(KHO, "/kho/phieu?kieu=supplier");
  // Đọc nút tạo trước: menu mở thì phần còn lại của trang bị ẩn.
  expect(await screen.findByRole("button", { name: /Thêm mới/u })).toBeTruthy();
  const actions = await rowActions();
  expect(actions.join()).toMatch(/Sửa.*Xóa/u);
});

it("Kho: form nhập kho có giá và công tắc cập nhật giá nhập", async () => {
  asRole(KHO, "/kho/phieu?moi=nhap");
  expect(await screen.findByText("Cập nhật giá nhập sản phẩm theo giá nhập lần này")).toBeTruthy();
  expect(screen.getByText("Tổng tiền hàng")).toBeTruthy();
});

it("Bán hàng gõ thẳng đường nhập kho: không mở form", async () => {
  asRole(BAN_HANG, "/kho/phieu?moi=nhap");
  expect((await screen.findAllByRole("button", { name: /^Thao tác với P/u })).length).toBeGreaterThan(0);
  expect(screen.queryByText("Tổng tiền hàng")).toBeNull();
});
