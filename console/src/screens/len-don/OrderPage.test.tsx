// @vitest-environment jsdom
// Trang Lên đơn không lộ chữ ghi chú nội bộ của đội làm ("dùng lại ... ở M4") ra nhân viên (Task 560, rà UI 29/11).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OrderPage } from "./OrderPage";
import { installFake } from "./orderTestkit";

beforeEach(() => {
  installFake();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("đầu trang nói đơn nhập tay đến từ đâu, không nhắc M4 hay khung dùng lại", () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <OrderPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByRole("heading", { name: "Lên đơn" })).toBeTruthy();
  expect(screen.getByText(/Đơn nhập tay: khách gọi điện, nhắn Zalo, Messenger/)).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/ở M\d/);
  expect(document.body.textContent).not.toMatch(/Khung này/);
});
