// @vitest-environment jsdom
// Xã đã lưu nằm ngoài 50 xã đầu của listAdminUnits vẫn hiện tên (máy chủ trả wardName), không hiện mã.
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderScreens, reply } from "../../app/screenTestkit";
import { PickupForm } from "./PickupForm";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const WAREHOUSE = { id: "0195f3b2-0070-7000-8000-000000000001", code: "MAIN", name: "Kho chính", status: "active" };
const PICKUP = {
  warehouseId: WAREHOUSE.id,
  version: 2,
  name: "Kho ELIMAZ",
  phone: "+84900000000",
  line: "Số 1 đường Thử",
  provinceCode: "T1",
  wardCode: "T1X99",
};

async function wardBox(pickup: object) {
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const url = new URL(req.url);
      if (url.pathname === "/api/v1/inventory/warehouses") return Promise.resolve(reply([WAREHOUSE]));
      if (url.pathname.endsWith("/pickup")) return Promise.resolve(reply(pickup));
      if (url.pathname === "/api/v1/admin-units")
        return Promise.resolve(
          reply({
            items: url.searchParams.has("parent") ? [{ code: "T1X0", name: "Phường Đầu", level: "ward" }] : [],
          }),
        );
      return Promise.resolve(reply({ name: "", phone: "", address: "", version: 0 }));
    }),
  );
  renderScreens([], "/kho", [{ path: "/kho", element: <PickupForm /> }]);
  return screen.findByLabelText("Xã, phường *");
}

it("xã ngoài danh sách trả về vẫn hiện tên", async () => {
  const box = await wardBox({ ...PICKUP, wardName: "Phường Cuối Danh Mục" });
  await waitFor(() => {
    expect(box).toHaveProperty("value", "Phường Cuối Danh Mục");
  });
});

it("mã không còn trong danh mục (không có wardName) thì ghi mã", async () => {
  const box = await wardBox(PICKUP);
  await waitFor(() => {
    expect(box).toHaveProperty("value", "Xã đã lưu (mã T1X99)");
  });
});
