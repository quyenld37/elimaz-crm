// @vitest-environment jsdom
// Hãng từ chối thì đơn phải báo rõ kèm lý do; đơn đang có vận đơn hay đã hủy thì không báo nhầm.
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Order } from "../../api";
import { renderScreens, reply } from "../../app/screenTestkit";
import { CarrierRefused } from "./CarrierRefused";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const order = (x: Partial<Order> = {}) => ({ id: "o1", code: "DH1", status: "confirmed", ...x }) as Order;
const refused = { id: "s1", accountName: "SPX", cancelKind: "create_rejected", createState: "rejected" };

function show(o: Order, items: unknown[], canRead = true) {
  const get = vi.fn<(r: Request) => Promise<Response>>(() => Promise.resolve(reply({ items })));
  vi.stubGlobal("fetch", get);
  renderScreens([], "/x", [{ path: "/x", element: <CarrierRefused o={o} canRead={canRead} /> }]);
  return () => get.mock.calls.filter(([r]) => r.url.includes("/shipments")).length;
}

it("hãng từ chối: báo chưa gửi được và lý do hãng trả", async () => {
  show(order(), [{ ...refused, createError: "spx_13451: Get Product Info Failed" }]);
  const box = await screen.findByRole("alert");
  expect(box.textContent).toContain("Chưa gửi được đơn qua SPX");
  expect(box.textContent).toContain("spx_13451: Get Product Info Failed");
});

it("hãng từ chối mà không có lý do: vẫn báo", async () => {
  show(order(), [refused]);
  expect((await screen.findByRole("alert")).textContent).toContain("Không có lý do kèm theo");
});

it("vận đơn mới nhất bị hủy vì lý do khác: không báo", async () => {
  const asked = show(order(), [{ ...refused, cancelKind: "manual" }]);
  await waitFor(() => {
    expect(asked()).toBe(1);
  });
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each([
  ["đã có vận đơn mới", order({ currentShipmentId: "s2" }), true],
  ["đơn đã hủy", order({ status: "cancelled" }), true],
  ["không có quyền xem vận đơn", order(), false],
])("%s: không hỏi, không báo", (_, o, canRead) => {
  const asked = show(o, [refused], canRead);
  expect(asked()).toBe(0);
  expect(screen.queryByRole("alert")).toBeNull();
});
