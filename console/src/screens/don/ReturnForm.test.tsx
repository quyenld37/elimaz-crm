// @vitest-environment jsdom
// Đụng tiền: phiếu đã lưu, hàng đã vào kho mà ghi hoàn tiền lỗi thì hộp phải còn nút ghi lại, không tạo phiếu thứ hai.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { Grant, Order } from "../../api";
import { meReply, reply } from "../../app/screenTestkit";
import { ReceiveReturn } from "./ReceiveReturn";
import { ReturnForm } from "./ReturnForm";
import { LoadOrder } from "./useOrderJobs";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const item = {
  id: "i1",
  position: 1,
  variantId: "v1",
  sku: "EA-1",
  name: "Áo thử",
  qty: 1,
  unitPrice: 100000,
  netAmount: 100000,
};
const order = {
  id: "o1",
  code: "DH1",
  status: "completed",
  label: "delivered",
  customerId: "c1",
  subtotal: 100000,
  shippingFee: 0,
  grandTotal: 100000,
  codAmount: 0,
  createdAt: "2026-12-24T00:00:00Z",
  version: 1,
  items: [item],
};
const ret = {
  id: "r1",
  code: "TH1",
  orderId: "o1",
  kind: "customer_return",
  status: "requested",
  refundAmount: 100000,
  items: [{ orderItemId: "i1", qty: 1 }],
  createdAt: "2026-12-24T00:00:00Z",
  version: 1,
};
const can = (permission: string): Grant => ({ permission, scope: { type: "all", id: "" } });
const show = (body: (o: Order) => ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LoadOrder id="o1" onClose={() => undefined}>
        {body}
      </LoadOrder>
    </QueryClientProvider>,
  );

it("ghi hoàn tiền lỗi: đơn tải lại có phiếu mới, hộp vẫn còn nút Ghi lại hoàn tiền", async () => {
  let created = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const path = new URL(req.url).pathname.replace("/api/v1", "");
      const route = `${req.method} ${path}`;
      if (route === "GET /me") {
        return Promise.resolve(meReply([can("order.return.receive"), can("cash.refunds.record")]));
      }
      if (route === "GET /orders/o1")
        return Promise.resolve(
          reply(created === 0 ? order : { ...order, returns: [{ id: "r1", code: "TH1", status: "requested" }] }),
        );
      if (route === "GET /returns/r1") return Promise.resolve(reply(ret));
      if (route === "POST /orders/o1/returns") {
        created += 1;
        return Promise.resolve(reply(ret, 201));
      }
      if (route === "POST /returns/r1/receive") return Promise.resolve(reply({ ...ret, status: "received" }));
      if (route === "GET /refund-obligations")
        return Promise.resolve(
          reply({ items: [{ id: "d1", returnId: "r1", status: "open", amount: 100000, paidAmount: 0 }] }),
        );
      return Promise.resolve(reply({ error: "internal", request_id: "t" }, 500));
    }),
  );
  show((o) => <ReturnForm o={o} onClose={() => undefined} />);

  fireEvent.click(await screen.findByRole("button", { name: "Tạo phiếu" }));
  fireEvent.click(await screen.findByRole("checkbox"));
  fireEvent.click(screen.getByRole("combobox", { name: "Trạng thái đơn trả" }));
  fireEvent.click(await screen.findByRole("option", { name: "Thành công" }));
  fireEvent.click(screen.getByRole("button", { name: "Lưu phiếu trả" }));

  // Đơn tải lại, phiếu cũ (chính phiếu vừa tạo) được đọc: hộp không được dựng lại từ đầu.
  await vi.waitFor(() => {
    expect(screen.getByRole("alert").textContent).toContain("Chưa ghi hoàn tiền");
  });
  await new Promise((r) => setTimeout(r, 300));
  expect(screen.getByRole("button", { name: "Ghi lại hoàn tiền" })).toBeTruthy();
  expect(created).toBe(1);
});

it("đơn gốc chưa Thành công: lập được phiếu, không chọn được Thành công; phiếu đã lập thì chưa nhận được hàng", async () => {
  const returns = [{ id: "r1", code: "TH1", kind: "customer_return", status: "requested" }];
  let early: object = { ...order, status: "confirmed", label: "shipping" };
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const path = new URL(req.url).pathname.replace("/api/v1", "");
      if (path === "/me") return Promise.resolve(meReply([can("order.return.receive")]));
      return Promise.resolve(reply(path === "/orders/o1" ? early : ret));
    }),
  );
  const why = /Đơn gốc chưa giao xong, kho chưa nhận được/u;

  show((o) => <ReturnForm o={o} onClose={() => undefined} />);
  fireEvent.click(await screen.findByRole("button", { name: "Tạo phiếu" }));
  expect(await screen.findByText(why)).toBeTruthy();
  fireEvent.click(await screen.findByRole("checkbox"));
  expect(screen.getByRole("button", { name: "Lưu phiếu trả" }).hasAttribute("disabled")).toBe(false);
  fireEvent.click(screen.getByRole("combobox", { name: "Trạng thái đơn trả" }));
  expect((await screen.findByRole("option", { name: "Thành công" })).getAttribute("aria-disabled")).toBe("true");
  cleanup();

  early = { ...early, returns };
  show((o) => <ReceiveReturn o={o} returnId="r1" onClose={() => undefined} />);
  expect(await screen.findByText(why)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Lưu" }).hasAttribute("disabled")).toBe(true);
});
