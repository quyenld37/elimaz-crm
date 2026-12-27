// @vitest-environment jsdom
// Quyền theo docs/quyen.md: Bán hàng chỉ xem phiếu (không giá nhập, không nút tạo, sửa, xóa); Kho lập phiếu và thấy giá.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PHIEU, khoGia } from "../../../qa/fakeKho.ts";
import { view } from "../../../qa/fakeSanPhamList.ts";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { screens } from "./route";
import { stubScreen } from "./screenStubs";

const BAN_HANG = [
  "inventory.read",
  "inventory.documents.read",
  "inventory.documents.detail",
  "inventory.move_lines.read",
  "catalog.read",
  "catalog.detail",
  "order.read",
  "customer.read",
];
const KHO = [
  ...BAN_HANG,
  "catalog.cost.read",
  "inventory.documents.create",
  "inventory.documents.post",
  "inventory.receipt.create",
  "inventory.supplier_return.create",
  "inventory.supplier_documents.update",
  "inventory.documents.update",
  "inventory.documents.note",
  "inventory.documents.delete",
  "inventory.move_lines.update",
  "inventory.move_lines.delete",
];

beforeEach(stubScreen);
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

/** Phiếu nhập lập tay của nhà cung cấp đầu tiên trong dữ liệu giả. */
const PN = PHIEU.find((p) => p.source === "supplier" && p.direction === "in" && p.lines.length < 5);
const editPath = () => `/kho/phieu?sua=${encodeURIComponent(PN?.key ?? "")}`;
const off = (el: HTMLElement) => el.matches(":disabled");

it.each([
  ["inventory.documents.note", { note: true, qty: false, remove: true }],
  ["inventory.move_lines.update", { note: false, qty: true, remove: true }],
  ["inventory.move_lines.delete", { note: false, qty: false, remove: false }],
])("sửa phiếu đã ghi sổ mà thiếu %s: khóa đúng phần đó", async (missing, expected) => {
  asRole(
    KHO.filter((k) => k !== missing),
    editPath(),
  );
  const note = await screen.findByLabelText("Ghi chú");
  const [qty] = screen.getAllByLabelText(/^Số lượng /u);
  expect({
    note: off(note),
    qty: qty !== undefined && off(qty),
    remove: screen.queryAllByRole("button", { name: /^Bỏ /u }).length > 0,
  }).toEqual(expected);
});

it.each([
  ["inventory.receipt.create", "true"],
  ["inventory.supplier_return.create", null],
])("phiếu nhập mới mà thiếu %s: lựa chọn Nhà cung cấp khóa = %s", async (missing, disabled) => {
  asRole(
    KHO.filter((k) => k !== missing),
    "/kho/phieu?moi=nhap",
  );
  fireEvent.keyDown(await screen.findByRole("combobox", { name: "Loại nhập hàng" }), { key: "Enter" });
  const option = await screen.findByRole("option", { name: "Nhà cung cấp" });
  expect(option.getAttribute("aria-disabled")).toBe(disabled);
});

it("thiếu inventory.move_lines.read: không có tab Sản phẩm xuất nhập kho", async () => {
  asRole(
    KHO.filter((k) => k !== "inventory.move_lines.read"),
    "/kho/phieu?tab=san-pham&kieu=supplier",
  );
  await screen.findAllByRole("button", { name: /^Thao tác với P/u });
  expect(screen.queryByRole("tab", { name: "Sản phẩm xuất nhập kho" })).toBeNull();
});

it("thiếu inventory.documents.detail: menu dòng không có Xem, Sửa, Xóa", async () => {
  asRole(
    KHO.filter((k) => k !== "inventory.documents.detail"),
    "/kho/phieu?kieu=supplier",
  );
  expect((await rowActions()).join()).not.toMatch(/Xem|Sửa|Xóa/u);
});
