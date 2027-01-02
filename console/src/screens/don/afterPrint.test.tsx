// @vitest-environment jsdom
// Như Nhanh: hộp in đóng lại là ghi lần in vào lịch trình, đơn chưa gửi hãng sang Đang đóng gói, không hỏi; đơn đã gửi hãng giữ nguyên.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Order } from "../../api";
import { emptyWrites, renderScreens, reply, stubApi } from "../../app/screenTestkit";
import { usePrint } from "./PrintDialog";

vi.mock("../../shared/khung", async (load) => ({
  ...(await load<typeof import("../../shared/khung")>()),
  usePerms: () => ({ can: () => true }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const order = (id: string, label: Order["label"], extra: Partial<Order> = {}) =>
  ({
    id,
    code: `DH-${id}`,
    label,
    version: 1,
    createdAt: "2027-01-01T00:00:00Z",
    items: [],
    ...extra,
  }) as unknown as Order;

/** Như hai màn in: hộp in đóng lại thì gọi afterPrint. */
function Screen({ ids }: { ids: readonly string[] }) {
  const job = usePrint(ids);
  if ("gate" in job) return job.gate;
  return <button onClick={job.afterPrint}>Hộp in đóng</button>;
}

async function show(orders: readonly Order[], hold: Promise<void> | null = null) {
  const fake = stubApi(
    { ...emptyWrites(), hold },
    (_, path) => {
      const o = orders.find((x) => path.endsWith(`/orders/${x.id}`));
      if (o !== undefined) return reply(o);
      if (path.includes("/shipments/")) return reply({ id: "s1" });
      return reply(path.endsWith("/settings/shop") ? { name: "ELIMAZ", version: 1 } : { items: [] });
    },
    () => reply({ items: [] }),
  );
  renderScreens([], "/x", [{ path: "/x", element: <Screen ids={orders.map((o) => o.id)} /> }]);
  fireEvent.click(await screen.findByRole("button", { name: "Hộp in đóng" }));
  return fake;
}

const paths = (f: { writes: { path: string }[] }) => f.writes.map((w) => w.path);

it("xác nhận đơn Mới rồi chuyển mọi đơn chưa gửi hãng, không hỏi", async () => {
  const fake = await show([order("a", "confirmed"), order("b", "new")]);
  await waitFor(() => {
    expect(paths(fake)).toEqual(["/api/v1/orders/print-log", "/api/v1/orders/b/confirm", "/api/v1/orders/packing"]);
  });
  expect(fake.writes[0]?.body).toEqual({ orderIds: ["a", "b"] });
  expect(fake.writes[2]?.body).toEqual({ orderIds: ["a", "b"], to: "picking" });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("in chung đơn đã gửi hãng và chưa gửi: chỉ chuyển đơn chưa gửi", async () => {
  const fake = await show([order("a", "confirmed", { currentShipmentId: "s1" }), order("b", "confirmed")]);
  await waitFor(() => {
    expect(fake.writes[1]?.body).toEqual({ orderIds: ["b"], to: "picking" });
  });
  expect(fake.writes[0]?.body).toEqual({ orderIds: ["a", "b"] });
  expect(fake.writes).toHaveLength(2);
});

it("máy chủ chưa trả lời việc ghi lần in: vẫn chuyển trạng thái ngay", async () => {
  const fake = await show([order("a", "confirmed")], new Promise<void>(() => undefined));
  await waitFor(() => {
    expect(paths(fake)).toEqual(["/api/v1/orders/print-log", "/api/v1/orders/packing"]);
  });
});

it("đơn đã gửi hãng: chỉ ghi lần in, không đổi trạng thái", async () => {
  const fake = await show([order("a", "confirmed", { currentShipmentId: "s1" })]);
  await waitFor(() => {
    expect(paths(fake)).toEqual(["/api/v1/orders/print-log"]);
  });
});
