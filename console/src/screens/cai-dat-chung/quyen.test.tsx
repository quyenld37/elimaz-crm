// @vitest-environment jsdom
// Cài đặt theo khóa máy chủ kiểm: địa chỉ lấy hàng theo shop.settings.manage, nguồn đơn theo order.source.manage.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { canSee } from "../../app/nav";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { SettingsIndex } from "../../shell/SettingsIndex";
import { screens as sources } from "../nguon-don/route";
import { screens } from "./route";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const grants = (permissions: readonly string[]) =>
  permissions.map((permission) => ({ permission, scope: { type: "all" as const, id: "" } }));

it.each([
  [["shop.settings.manage", "inventory.read"], 1],
  // Thiếu inventory.read thì không chọn được kho: ẩn khối.
  [["shop.settings.manage"], 0],
])("quyền %j: số khối Địa chỉ lấy hàng là %i", async (permissions, blocks) => {
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) =>
      Promise.resolve(
        new URL(req.url).pathname === "/api/v1/me"
          ? meReply(grants(permissions))
          : reply(req.url.includes("warehouses") ? [] : { name: "", phone: "", address: "", version: 0 }),
      ),
    ),
  );
  renderScreens(screens, "/cai-dat/chung");
  await screen.findByText("Cài đặt khác");
  expect(screen.queryAllByText(/Địa chỉ lấy hàng/u).length > 0 ? 1 : 0).toBe(blocks);
});

it("Cài đặt chung và Nguồn đơn hàng mở theo đúng khóa", () => {
  const see = (list: typeof screens, ...p: string[]) => list.map((s) => canSee(grants(p), s));
  expect(see(screens, "fulfillment.settings.manage")).toEqual([false]);
  expect(see(sources, "order.settings.manage", "order.read")).toEqual([false]);
  expect(see(sources, "order.source.manage")).toEqual([true]);
});

it("gõ thẳng /cai-dat khi không mở được mục nào: câu không có quyền", () => {
  render(
    <MemoryRouter>
      <SettingsIndex screens={[]} grants={[]} />
    </MemoryRouter>,
  );
  expect(screen.getByText("Bạn không có quyền truy cập trang này")).toBeTruthy();
});

it("đọc lại bị 429 (kể cả /me): form giữ nguyên, chữ đang gõ không mất", async () => {
  let limited = false;
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const { pathname } = new URL(req.url);
      if (limited) return Promise.resolve(reply({ error: "rate_limited", request_id: "t" }, 429));
      if (pathname === "/api/v1/me")
        return Promise.resolve(meReply(grants(["shop.settings.manage", "inventory.read"])));
      if (pathname.endsWith("/pickup")) return Promise.resolve(reply({ warehouseId: "k1", version: 0 }));
      if (pathname.endsWith("/warehouses"))
        return Promise.resolve(reply([{ id: "k1", code: "MAIN", name: "Kho chính", status: "active" }]));
      return Promise.resolve(reply({ name: "", phone: "", address: "", version: 0, items: [] }));
    }),
  );
  const { qc } = renderScreens(screens, "/cai-dat/chung");
  fireEvent.change(await screen.findByLabelText("Tên shop *"), { target: { value: "Shop đang gõ" } });
  fireEvent.change(await screen.findByLabelText("Người giao *"), { target: { value: "Kho đang gõ" } });
  limited = true;
  await act(() => qc.invalidateQueries({ refetchType: "active" }));
  expect(screen.getByDisplayValue("Shop đang gõ")).toBeTruthy();
  expect(screen.getByDisplayValue("Kho đang gõ")).toBeTruthy();
});
