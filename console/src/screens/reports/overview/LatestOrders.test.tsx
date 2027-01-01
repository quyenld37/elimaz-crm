// @vitest-environment jsdom
// Đơn khách trả nằm chung danh sách với đơn bán: phải ghi rõ là khách trả và hiện số tiền trả lại, không như một đơn bán.
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderScreens, reply } from "../../../app/screenTestkit";
import { LatestOrders } from "./LatestOrders";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sale = {
  id: "o1",
  customerName: "Khách mua",
  status: "delivered",
  grandTotal: 580_000,
  createdAt: "2026-12-20T03:00:00Z",
};
const back = { ...sale, id: "o2", customerName: "Khách gửi trả", kind: "customer_return", collectAmount: -284_999 };

it("đơn khách trả ghi Khách trả và số tiền trả lại, đơn bán giữ nguyên", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(reply({ items: [sale, back] }))),
  );
  renderScreens([], "/x", [{ path: "/x", element: <LatestOrders /> }]);
  const row = (name: string) => screen.getByText(name).closest("li")?.textContent ?? "";
  await screen.findByText("Khách gửi trả");
  expect(row("Khách gửi trả")).toMatch(/284\.999/u);
  expect(row("Khách gửi trả")).toContain("Khách trả ·");
  expect(row("Khách gửi trả")).not.toMatch(/580\.000/u);
  expect(row("Khách mua")).toMatch(/580\.000/u);
  expect(row("Khách mua")).not.toContain("Khách trả");
});

it("mở đơn là một bước lịch sử: Back về Tổng quan, không về màn đứng trước", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(reply({ items: [sale] }))),
  );
  const { router } = renderScreens([], "/truoc", [
    { path: "/truoc", element: null },
    { path: "/x", element: <LatestOrders /> },
  ]);
  await act(() => router.navigate("/x"));
  fireEvent.click(await screen.findByText("Khách mua"));
  expect(router.state.location.search).toBe("?don=o1");
  await act(() => router.navigate(-1));
  expect(router.state.location.pathname + router.state.location.search).toBe("/x");
});
