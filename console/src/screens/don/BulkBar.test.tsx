// @vitest-environment jsdom
// Chọn nhiều có đơn chờ khách chuyển khoản: bỏ qua đơn đó, vẫn làm các đơn còn lại.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { OrderListItem } from "../../api";
import { emptyWrites, meReply, renderScreens, reply, stubApi } from "../../app/screenTestkit";
import { BulkBar } from "./BulkBar";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (id: string, label: "new" | "awaiting_payment"): OrderListItem => ({
  id,
  code: id,
  label,
  status: "new",
  customerId: "c1",
  customerName: "A",
  grandTotal: 500_000,
  codAmount: 500_000,
  itemCount: 1,
  createdAt: "2026-12-19T07:00:00Z",
  duplicateSuspect: false,
});

function show(chosen: readonly OrderListItem[]) {
  const writes = emptyWrites();
  const printed = vi.fn<(ids: readonly string[]) => void>();
  stubApi(
    writes,
    (_, path) =>
      path === "/api/v1/me"
        ? meReply([{ permission: "order.confirm", scope: { type: "all", id: "" } }])
        : reply({ version: 1 }),
    () => reply({ version: 2 }),
  );
  const bar = (
    <BulkBar chosen={chosen} can={() => true} onPicked={() => undefined} onPrint={printed} onFix={() => undefined} />
  );
  renderScreens([], "/x", [{ path: "/x", element: bar }]);
  return { writes: writes.writes, printed };
}

const button = (name: RegExp) => screen.findByRole<HTMLButtonElement>("button", { name });

it("3 đơn có 1 đơn chờ: xác nhận, gửi hãng, in 2 đơn còn lại, có dòng báo bỏ qua", async () => {
  const { writes, printed } = show([row("o1", "new"), row("o2", "awaiting_payment"), row("o3", "new")]);
  screen.getByText("Bỏ qua 1 đơn chờ khách chuyển khoản khi xác nhận, gửi hãng, in");
  expect((await button(/Gửi sang hãng \(2\)/)).disabled).toBe(false);
  fireEvent.click(await button(/In đơn \(2\)/));
  expect(printed).toHaveBeenCalledWith(["o1", "o3"]);
  const confirm = await button(/Xác nhận \(2\)/);
  expect(confirm.disabled).toBe(false);
  fireEvent.click(confirm);
  await waitFor(() => {
    expect(writes.map((w) => w.path)).toEqual(["/api/v1/orders/o1/confirm", "/api/v1/orders/o3/confirm"]);
  });
});

it("mọi đơn đều chờ: khóa cả ba nút, có lý do", async () => {
  show([row("o1", "awaiting_payment"), row("o2", "awaiting_payment")]);
  screen.getByText("2 đơn chờ khách chuyển khoản, chưa xác nhận, gửi hãng hay in được");
  expect((await button(/Xác nhận/)).disabled).toBe(true);
  expect((await button(/Gửi sang hãng/)).disabled).toBe(true);
  expect((await button(/In đơn/)).disabled).toBe(true);
});
