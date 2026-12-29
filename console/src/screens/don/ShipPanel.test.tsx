// @vitest-environment jsdom
// Chưa đọc được mức phí khi khách từ chối ở Cài đặt thì không hỏi giá theo số đoán; đọc được thì hỏi đúng mức đó.
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Order } from "../../api";
import { emptyWrites, meReply, renderScreens, reply, stubApi } from "../../app/screenTestkit";
import { ShipPanel } from "./ShipPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PERMS = ["fulfillment.read", "fulfillment.quote", "fulfillment.ship"];

function show(id: string, settings: () => Response | Promise<Response>, shippingDraft?: Order["shippingDraft"]) {
  const o = {
    id,
    code: "DH1",
    status: "confirmed",
    version: 1,
    items: [],
    subtotal: 200_000,
    shippingFee: 30_000,
    codAmount: 230_000,
    ...(shippingDraft === undefined ? {} : { shippingDraft }),
  } as unknown as Order;
  const fake = stubApi(
    emptyWrites(),
    (_, path) => {
      if (path === "/api/v1/me")
        return meReply(PERMS.map((permission) => ({ permission, scope: { type: "all" as const, id: "" } })));
      if (path === "/api/v1/fulfillment-settings") return settings() as Response; // stubApi chờ được cả Promise
      return reply({ items: [] });
    },
    () => reply({ requestId: "r1" }, 202),
  );
  renderScreens([], "/x", [
    { path: "/x", element: <ShipPanel o={o} can={(p) => PERMS.includes(p)} onPrint={() => undefined} /> },
  ]);
  return () => fake.writes.filter((w) => w.path.endsWith("/shipping-quotes"));
}

it("cài đặt về chậm: chờ rồi mới hỏi giá, một lần, đúng mức chung", async () => {
  let answer: (r: Response) => void = () => undefined;
  const asked = show("a", () => new Promise<Response>((done) => (answer = done)));
  await screen.findByText("Bảng giá vận chuyển");
  await new Promise((r) => setTimeout(r, 50));
  expect(asked()).toHaveLength(0);
  answer(reply({ version: 1, feeOnRefuse: 45_000 }));
  await waitFor(() => {
    expect(asked()).toHaveLength(1);
  });
  expect(asked()[0]).toMatchObject({ body: { options: { feeOnRefuse: 45_000 } } });
});

it("cài đặt đọc lỗi: báo rõ, không hỏi giá, nút gửi tắt", async () => {
  const asked = show("b", () => reply({ error: "not_found" }, 404));
  expect((await screen.findByRole("alert", {}, { timeout: 5000 })).textContent).toContain("Chưa đọc được mức phí");
  expect(asked()).toHaveLength(0);
  expect(screen.getByRole("button", { name: "Gửi hãng vận chuyển" })).toHaveProperty("disabled", true);
});

it("đơn đã tắt phí thì không cần cài đặt, gửi hẳn 0", async () => {
  const asked = show("c", () => reply({ error: "not_found" }, 404), { feeOnRefuse: 0, partialDelivery: false });
  await waitFor(() => {
    expect(asked()).toHaveLength(1);
  });
  expect(asked()[0]).toMatchObject({ body: { options: { feeOnRefuse: 0 } } });
});
