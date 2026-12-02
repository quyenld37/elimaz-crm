// @vitest-environment jsdom
// Trang Lên đơn không lộ chữ ghi chú nội bộ của đội làm ("dùng lại ... ở M4") ra nhân viên (Task 560, rà UI 29/11).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OrderPage } from "./OrderPage";
import { C1, installFake } from "./orderTestkit";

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

function renderAt(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <OrderPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("?khach=<id> chọn sẵn khách đó (hồ sơ có địa chỉ đã lưu thì điền sẵn)", async () => {
  renderAt(`/don/moi?khach=${C1}`);
  expect(await screen.findByText("KH000231", { selector: ".ui-chip" })).toBeTruthy();
  expect(screen.queryByText(/Không mở được khách/)).toBeNull();
});

it("?khach=<mã KH> cũng chọn sẵn khách", async () => {
  renderAt("/don/moi?khach=KH000231");
  expect(await screen.findByText("KH000231", { selector: ".ui-chip" })).toBeTruthy();
});

it("?khach= không có hồ sơ → báo rõ, form vẫn dùng được với ô tìm khách trống", async () => {
  renderAt("/don/moi?khach=KH999999");
  expect(await screen.findByText(/Không mở được khách "KH999999"/)).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Tìm khách theo đuôi SĐT, tên hoặc mã KH" })).toBeTruthy();
});

it("không có ?khach= thì form trống như cũ, không gọi hồ sơ khách", async () => {
  renderAt("/don/moi");
  expect(await screen.findByRole("combobox", { name: "Tìm khách theo đuôi SĐT, tên hoặc mã KH" })).toBeTruthy();
});
