// @vitest-environment jsdom
// Yêu cầu đổi địa chỉ đang chờ hãng: hãng không nối CRM thì phải có nút ghi kết quả, không thì địa chỉ trên đơn kẹt mãi.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Order } from "../../api";
import { renderScreens, reply } from "../../app/screenTestkit";
import { AddressWait } from "./AddressWait";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const o = { id: "o1", code: "DH1" } as Order;
const change = { id: "c1", shipmentId: "s1", mode: "manual", status: "pending", createdAt: "2026-12-29T08:36:36Z" };

function show(items: unknown[], canShip = true) {
  const sent: { url: string; body: unknown }[] = [];
  const get = vi.fn(async (r: Request) => {
    if (r.method === "POST") {
      sent.push({ url: new URL(r.url).pathname, body: await r.json() });
      return reply({ ...change, status: "confirmed" });
    }
    return reply({ items });
  });
  vi.stubGlobal("fetch", get);
  renderScreens([], "/x", [{ path: "/x", element: <AddressWait o={o} shipmentId="s1" canShip={canShip} /> }]);
  return { get, sent };
}

it.each([
  ["Hãng đã đổi", "confirmed"],
  ["Hãng không đổi", "rejected"],
])("hãng không nối CRM: bấm %s thì gửi %s", async (name, result) => {
  const { sent } = show([change]);
  fireEvent.click(await screen.findByRole("button", { name }));
  await waitFor(() => {
    expect(sent).toEqual([{ url: "/api/v1/address-changes/c1/resolve", body: { result } }]);
  });
});

it("hãng nối CRM đang chờ trả lời: chỉ báo, không có nút", async () => {
  show([{ ...change, mode: "api" }]);
  await screen.findByText(/Đang chờ hãng trả lời/u);
  expect(screen.queryByRole("button")).toBeNull();
});

it("chưa rõ hãng nhận chưa (unknown): nhân viên ghi được", async () => {
  show([{ ...change, mode: "api", status: "unknown" }]);
  await screen.findByRole("button", { name: "Hãng đã đổi" });
});

it("không có quyền gửi vận chuyển: thấy lời nhắc, không có nút", async () => {
  show([change], false);
  await screen.findByText(/Địa chỉ trên đơn chưa đổi/u);
  expect(screen.queryByRole("button")).toBeNull();
});

it("không có yêu cầu nào: không hiện gì", async () => {
  const { get } = show([]);
  await waitFor(() => {
    expect(get).toHaveBeenCalled();
  });
  expect(screen.queryByText(/địa chỉ/iu)).toBeNull();
});
