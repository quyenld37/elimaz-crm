// @vitest-environment jsdom
// Trình duyệt không cho biết bấm In hay Hủy: chỉ khi người dùng bấm Đã in thì đơn mới được xác nhận và đổi trạng thái.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Order } from "../../api";
import { emptyWrites, renderScreens, reply, stubApi } from "../../app/screenTestkit";
import { AskPrinted, usePrint } from "./PrintDialog";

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
  return (
    <>
      <button onClick={job.afterPrint}>Hộp in đóng</button>
      <AskPrinted job={job} />
    </>
  );
}

async function show(orders: readonly Order[]) {
  const fake = stubApi(
    emptyWrites(),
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

it.each(["Chưa in", "Close"])("%s: không xác nhận, không đổi trạng thái", async (name) => {
  const fake = await show([order("a", "new")]);
  await screen.findByText("Đã in xong phiếu chưa?");
  expect(fake.writes).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name }));
  await waitFor(() => {
    expect(screen.queryByText("Đã in xong phiếu chưa?")).toBeNull();
  });
  expect(fake.writes).toEqual([]);
});

it("Đã in: hỏi một lần cho nhiều đơn, xác nhận đơn Mới rồi chuyển cả hai", async () => {
  const fake = await show([order("a", "confirmed"), order("b", "new")]);
  fireEvent.click(await screen.findByRole("button", { name: "Đã in" }));
  await waitFor(() => {
    expect(paths(fake)).toEqual(["/api/v1/orders/b/confirm", "/api/v1/orders/packing"]);
  });
  expect(fake.writes[1]?.body).toEqual({ orderIds: ["a", "b"], to: "picking" });
});

it("đơn đã gửi hãng: không hỏi", async () => {
  const fake = await show([order("a", "confirmed", { currentShipmentId: "s1" })]);
  expect(screen.queryByText("Đã in xong phiếu chưa?")).toBeNull();
  expect(fake.writes).toEqual([]);
});
