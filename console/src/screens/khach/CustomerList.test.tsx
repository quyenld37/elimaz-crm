// @vitest-environment jsdom
// Dữ liệu riêng tư: chữ tìm (SĐT) không vào đường link. Và số đã sửa trong tab không dính sang tab khác.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { screens } from "./route";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("gõ SĐT: gửi cho máy chủ, không vào đường link; đổi tab thì ô số về số dựng sẵn", async () => {
  const asked: URLSearchParams[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const url = new URL(req.url);
      if (url.pathname === "/api/v1/me") return Promise.resolve(meReply([]));
      if (url.pathname === "/api/v1/customers/counts")
        return Promise.resolve(reply({ total: 0, tabs: { buyMany: 0, buyOften: 0, buyLapsed: 0 } }));
      asked.push(url.searchParams);
      return Promise.resolve(reply({ items: [] }));
    }),
  );
  const { router } = renderScreens(screens, "/khach?tab=often");
  const here = () => router.state.location.search + JSON.stringify(router.state.location.state);

  fireEvent.change(screen.getByLabelText("Khách hàng"), { target: { value: "0987 112 233" } });
  await waitFor(() => {
    expect(asked.at(-1)?.get("q")).toBe("0987 112 233");
  });
  expect(here()).not.toMatch(/0987|112|233/u);

  fireEvent.change(screen.getByLabelText("Số lần mua từ"), { target: { value: "9" } });
  fireEvent.click(screen.getByRole("button", { name: "Lọc" }));
  await waitFor(() => {
    expect(asked.at(-1)?.get("purchasesFrom")).toBe("9");
  });
  expect(here()).toContain("muaTu=9");
  expect(here()).not.toMatch(/0987|112|233/u);

  fireEvent.click(screen.getByRole("tab", { name: /Lâu chưa mua/u }));
  await waitFor(() => {
    expect(asked.at(-1)?.get("idleFrom")).toBe("60");
  });
  expect(screen.getByLabelText("Số lần mua từ")).toHaveProperty("value", "4");
  fireEvent.click(screen.getByRole("tab", { name: /Mua thường xuyên/u }));
  expect(screen.getByLabelText("Số lần mua từ")).toHaveProperty("value", "4");
});

/** Từ Chăm sóc khách sang danh sách rồi mở khách Lan, như nhân viên bấm menu. */
async function openFromList() {
  const stats = { orderCount: 0, deliveredCount: 0, returnedCount: 0, totalSpent: 0, returnRateBp: 0 };
  const lan = { id: "c1", code: "KH1", fullName: "Nguyễn Lan", stats };
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const { pathname } = new URL(req.url);
      if (pathname === "/api/v1/me")
        return Promise.resolve(
          meReply(
            ["customer.read", "customer.detail", "customer.create"].map((permission) => ({
              permission,
              scope: { type: "all", id: "" },
            })),
          ),
        );
      if (pathname === "/api/v1/customers/counts")
        return Promise.resolve(reply({ total: 1, tabs: { buyMany: 0, buyOften: 0, buyLapsed: 0 } }));
      if (pathname === "/api/v1/customers") return Promise.resolve(reply({ items: [{ ...lan, phones: [] }] }));
      if (pathname === "/api/v1/customers/c1")
        return Promise.resolve(reply({ ...lan, version: 1, identities: [], addresses: [] }));
      return Promise.resolve(reply({ items: [] }));
    }),
  );
  const list = screens.filter((s) => s.path === "/khach");
  const { router } = renderScreens(list, "/cham-soc", [{ path: "/cham-soc", element: <p>Chăm sóc</p> }]);
  await act(() => router.navigate("/khach?tab=often"));
  fireEvent.click(await screen.findByRole("button", { name: "Nguyễn Lan" }));
  await screen.findByRole("heading", { name: "Nguyễn Lan" });
  return { router, here: () => router.state.location.pathname + router.state.location.search };
}

it("mở chi tiết khách rồi bấm Back: về danh sách, không nhảy sang màn đứng trước", async () => {
  const { router, here } = await openFromList();
  await act(() => router.navigate(-1));
  expect(here()).toBe("/khach?tab=often");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("đổi tab rồi đóng chi tiết bằng X: về danh sách, Back tiếp theo về màn đứng trước", async () => {
  const { router, here } = await openFromList();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Sổ điểm" }));
  await waitFor(() => {
    expect(here()).toContain("the=diem");
  });
  fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
  await waitFor(() => {
    expect(here()).toBe("/khach?tab=often");
  });
  await act(() => router.navigate(-1));
  expect(here()).toBe("/cham-soc");
});

it("mở form Thêm khách rồi bấm Back: về danh sách", async () => {
  const { router, here } = await openFromList();
  await act(() => router.navigate(-1));
  fireEvent.keyDown(screen.getByRole("button", { name: /Thêm/u }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Thêm khách hàng" }));
  expect(here()).toBe("/khach?tab=often&sua=moi");
  await act(() => router.navigate(-1));
  expect(here()).toBe("/khach?tab=often");
});
