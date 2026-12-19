// @vitest-environment jsdom
// Khối Tiền đã thu, Nghĩa vụ hoàn trên khung chi tiết đơn (Task 719 phần 2; HV33, HV34): ghi phiếu thu gửi đúng cách
// thu, số tiền; vượt số còn phải thu thì không gửi; miễn hoàn đòi lý do; khối ẩn khi thiếu quyền.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { O1, grantsOf, installFake, listItem, onlyWrite, order, renderAt, type Fake } from "./donTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.grants = grantsOf("cash.payments.record", "cash.cod.read", "cash.refunds.record", "cash.refunds.waive");
  fake.list = [listItem()];
  fake.orders.set(O1, order({ id: O1, code: "DH0001236", version: 7, grandTotal: 1_000_000, prepaidTotal: 0 }));
});
afterEach(() => {
  cleanup();
});

const OB = {
  id: "0195f3b2-0000-7000-8000-00000000ob01",
  orderId: O1,
  orderCode: "DH0001236",
  source: "order_cancel" as const,
  amount: 300_000,
  paidAmount: 0,
  status: "open" as const,
  createdAt: "2026-11-19T01:00:00Z",
  version: 1,
};

describe("Tiền đã thu", () => {
  it("Ghi phiếu thu: chuyển khoản 200.000 ₫ gửi method, amount; khóa chống trùng có", async () => {
    renderAt(`/don?mo=${O1}`);
    fireEvent.click(await screen.findByRole("button", { name: "Ghi phiếu thu" }));
    const dlg = await screen.findByRole("dialog", { name: /Ghi phiếu thu/ });
    fireEvent.change(within(dlg).getByLabelText("Số tiền *"), { target: { value: "200000" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Ghi phiếu thu" }));
    expect(await onlyWrite(fake, `/api/v1/orders/${O1}/payments`)).toEqual({
      method: "bank_transfer",
      amount: 200_000,
    });
    expect(fake.writes[0]?.key).not.toBeNull();
  });

  it("số tiền vượt số còn phải thu: báo lý do, không gửi gì", async () => {
    renderAt(`/don?mo=${O1}`);
    fireEvent.click(await screen.findByRole("button", { name: "Ghi phiếu thu" }));
    const dlg = await screen.findByRole("dialog", { name: /Ghi phiếu thu/ });
    fireEvent.change(within(dlg).getByLabelText("Số tiền *"), { target: { value: "2000000" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Ghi phiếu thu" }));
    expect(await within(dlg).findByText(/Vượt số còn phải thu/)).toBeTruthy();
    expect(fake.writes).toHaveLength(0);
  });

  it("thiếu cash.payments.record, cash.cod.read: không có khối tiền", async () => {
    fake.grants = grantsOf();
    fake.obligations = [OB];
    renderAt(`/don?mo=${O1}`);
    await screen.findByRole("heading", { name: "DH0001236" });
    expect(screen.queryByText("Tiền đã thu")).toBeNull();
    expect(screen.queryByText("Nghĩa vụ hoàn")).toBeNull();
  });
});

describe("Nghĩa vụ hoàn", () => {
  it("Miễn hoàn đòi lý do; có lý do thì gửi", async () => {
    fake.obligations = [OB];
    renderAt(`/don?mo=${O1}`);
    fireEvent.click(await screen.findByRole("button", { name: "Miễn hoàn" }));
    const dlg = await screen.findByRole("dialog", { name: /Miễn hoàn/ });
    fireEvent.click(within(dlg).getByRole("button", { name: "Miễn hoàn" }));
    expect(await within(dlg).findByText("Ghi lý do miễn hoàn")).toBeTruthy();
    expect(fake.writes).toHaveLength(0);
    fireEvent.change(within(dlg).getByLabelText("Lý do *"), { target: { value: "Khách đồng ý bỏ cọc" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Miễn hoàn" }));
    expect(await onlyWrite(fake, `/api/v1/refund-obligations/${OB.id}/waive`)).toEqual({
      reason: "Khách đồng ý bỏ cọc",
    });
  });

  it("Ghi phiếu chi: mặc định số còn phải hoàn", async () => {
    fake.obligations = [OB];
    renderAt(`/don?mo=${O1}`);
    fireEvent.click(await screen.findByRole("button", { name: "Ghi phiếu chi" }));
    const dlg = await screen.findByRole("dialog", { name: /Chi hoàn/ });
    fireEvent.click(within(dlg).getByRole("button", { name: "Ghi phiếu chi" }));
    expect(await onlyWrite(fake, `/api/v1/refund-obligations/${OB.id}/payments`)).toEqual({ amount: 300_000 });
  });
});
