// @vitest-environment jsdom
// SĐT bị che: hộp in phiếu trả cảnh báo như hộp in đơn, vẫn cho in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { reply } from "../../app/screenTestkit";
import type { ReturnRow } from "./pendingApi";
import { PrintReturn, TEXT_MASKED_PRINT } from "./PrintDialog";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (customerPhone: string): ReturnRow => ({
  id: "r1",
  code: "TH1",
  orderId: "o1",
  orderCode: "DH1",
  customerName: "Lan",
  customerPhone,
  reason: "Không vừa",
  status: "requested",
  version: 1,
  kind: "customer_return",
  refundAmount: 0,
  createdAt: "2026-12-25T00:00:00Z",
  items: [],
});

const SHOP = { name: "ELIMAZ", phone: "+84900000000", address: "1 Đường Mẫu", version: 1 };

const show = (customerPhone: string) => {
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => Promise.resolve(reply(req.url.endsWith("/settings/shop") ? SHOP : { items: [] }))),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PrintReturn r={row(customerPhone)} onClose={() => undefined} />
    </QueryClientProvider>,
  );
};

it("SĐT che thì cảnh báo, vẫn có nút In", async () => {
  show("******6789");
  expect((await screen.findByRole("alert")).textContent).toBe(TEXT_MASKED_PRINT);
  expect(screen.getByRole("button", { name: "In" })).toHaveProperty("disabled", false);
});

it("đủ số thì không cảnh báo", async () => {
  show("0912345678");
  await screen.findByTitle("Xem trước bản in");
  expect(screen.queryByRole("alert")).toBeNull();
});
