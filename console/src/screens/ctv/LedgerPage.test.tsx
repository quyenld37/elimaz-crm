// @vitest-environment jsdom
// Sổ hoa hồng: danh sách hoa hồng, tab "Cần xem" với ghi nhận tạm giữ (Không tính cần lý do).
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commission, grantsOf, held, installFake, renderAt, type Fake } from "./ctvTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.grants = grantsOf("affiliate.attribution.manage");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Sổ hoa hồng", () => {
  it("0 dòng và nhiều dòng", async () => {
    renderAt("/ctv/so");
    expect(await screen.findByText("Chưa có hoa hồng nào")).toBeTruthy();
    cleanup();
    fake.commissions = [
      commission(),
      commission({ id: "c2", orderCode: "DH0002", amount: undefined, rateBp: undefined }),
    ];
    renderAt("/ctv/so");
    const row = await screen.findByRole("row", { name: /DH0001/ });
    expect(within(row).getByText("28.000 ₫")).toBeTruthy();
    expect(within(await screen.findByRole("row", { name: /DH0002/ })).getByText("Chưa có quy tắc")).toBeTruthy();
  });

  it("Cần xem: Không tính phải có lý do rồi gửi release=false", async () => {
    fake.held = [held()];
    renderAt("/ctv/so");
    fireEvent.click(await screen.findByRole("tab", { name: /Cần xem/ }));
    const row = await screen.findByRole("row", { name: /DH0001/ });
    expect(within(row).getByText("Đơn dồn dập")).toBeTruthy();
    await waitFor(() => {
      expect(within(row).getByRole("button", { name: "Không tính" }).hasAttribute("disabled")).toBe(false);
    });
    fireEvent.click(within(row).getByRole("button", { name: "Không tính" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByRole("button", { name: "Không tính" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(within(dlg).getByLabelText(/Lý do/), { target: { value: "Khách tự mua" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Không tính" }));
    await waitFor(() => {
      expect(fake.writes.length).toBe(1);
    });
    expect(fake.writes[0]?.body).toMatchObject({ release: false, reason: "Khách tự mua", version: 1 });
  });
});
