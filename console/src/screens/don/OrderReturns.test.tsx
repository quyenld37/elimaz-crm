// @vitest-environment jsdom
// Khối Phiếu trả, hộp Tạo phiếu trả/đổi trên khung chi tiết đơn (Task 719 phần 2; HV19, HV26): tạo phiếu gửi dòng và số
// lượng; không chọn dòng thì không gửi; nhận hàng khóa tới khi đủ số; hủy phiếu hỏi lại; thiếu quyền thì không có nút.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Return } from "../../api";
import {
  I1,
  O1,
  R1,
  grantsOf,
  installFake,
  listItem,
  onlyWrite,
  order,
  orderItem,
  renderAt,
  type Fake,
} from "./donTestkit";

let fake: Fake;
const ret = (p: Partial<Return> = {}): Return => ({
  id: R1,
  code: "PT0001",
  orderId: O1,
  kind: "customer_return",
  status: "requested",
  refundAmount: 620_000,
  items: [{ id: "ri1", orderItemId: I1, qty: 1, refundAmount: 620_000 }],
  createdAt: "2026-11-19T01:00:00Z",
  version: 3,
  ...p,
});
beforeEach(() => {
  fake = installFake();
  fake.grants = grantsOf("order.return", "order.return.receive");
  fake.list = [listItem({ label: "delivered", status: "delivered" })];
  fake.orders.set(
    O1,
    order({
      id: O1,
      code: "DH0001236",
      status: "delivered",
      label: "delivered",
      items: [orderItem({ id: I1, qty: 3 })],
    }),
  );
});
afterEach(() => {
  cleanup();
});

describe("Tạo phiếu trả/đổi", () => {
  it("chọn 1 dòng, tăng lên 2 → Tạo phiếu trả gửi kind và số lượng", async () => {
    renderAt(`/don?mo=${O1}&nhom=all`);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo phiếu trả/đổi" }));
    const dlg = await screen.findByRole("dialog", { name: /Trả\/đổi hàng/ });
    fireEvent.click(within(dlg).getByRole("checkbox"));
    fireEvent.click(within(dlg).getByRole("button", { name: "Thêm 1" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Tạo phiếu trả" }));
    expect(await onlyWrite(fake, `/api/v1/orders/${O1}/returns`)).toEqual({
      kind: "customer_return",
      lines: [{ orderItemId: I1, qty: 2 }],
    });
  });

  it("chưa chọn dòng nào: báo lý do, không gửi", async () => {
    renderAt(`/don?mo=${O1}&nhom=all`);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo phiếu trả/đổi" }));
    const dlg = await screen.findByRole("dialog", { name: /Trả\/đổi hàng/ });
    fireEvent.click(within(dlg).getByRole("button", { name: "Tạo phiếu trả" }));
    expect(await within(dlg).findByText("Chọn ít nhất một dòng")).toBeTruthy();
    expect(fake.writes).toHaveLength(0);
  });

  it("thiếu order.create: Đổi hàng khóa kèm lý do", async () => {
    renderAt(`/don?mo=${O1}&nhom=all`);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo phiếu trả/đổi" }));
    const dlg = await screen.findByRole("dialog", { name: /Trả\/đổi hàng/ });
    expect(within(dlg).getByRole("radio", { name: "Đổi hàng" }).hasAttribute("disabled")).toBe(true);
    expect(within(dlg).getByText(/Đổi hàng cần quyền lên đơn/)).toBeTruthy();
  });
});

describe("Phiếu trả của đơn", () => {
  beforeEach(() => {
    const o = fake.orders.get(O1);
    if (o !== undefined)
      fake.orders.set(O1, {
        ...o,
        returns: [{ id: R1, code: "PT0001", kind: "customer_return", status: "requested" }],
      });
    fake.returns.set(R1, ret());
  });

  it("Nhận hàng trả: chưa đủ số thì không gửi; Tất cả tốt rồi nhận gửi version và số Tốt", async () => {
    renderAt(`/don?mo=${O1}&nhom=all`);
    fireEvent.click(await screen.findByRole("button", { name: "Nhận hàng trả" }));
    const dlg = await screen.findByRole("dialog", { name: /Nhận hàng trả · PT0001/ });
    fireEvent.click(within(dlg).getByRole("button", { name: "Nhận vào kho" }));
    expect(fake.writes).toHaveLength(0);
    fireEvent.click(within(dlg).getByRole("button", { name: "Tất cả tốt" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Nhận vào kho" }));
    const body = await onlyWrite(fake, `/api/v1/returns/${R1}/receive`);
    expect(body).toMatchObject({ version: 3 });
    expect(JSON.stringify(body)).toContain('"sellable":1');
  });

  it("Hủy phiếu hỏi lại; Không hủy thì không gửi", async () => {
    renderAt(`/don?mo=${O1}&nhom=all`);
    fireEvent.click(await screen.findByRole("button", { name: "Hủy phiếu" }));
    const ask = await screen.findByRole("alertdialog", { name: /Hủy phiếu PT0001/ });
    fireEvent.click(within(ask).getByRole("button", { name: "Không hủy" }));
    expect(fake.writes).toHaveLength(0);
  });

  it("thiếu order.return, order.return.receive: không có nút trên phiếu và không có Tạo phiếu", async () => {
    fake.grants = grantsOf();
    renderAt(`/don?mo=${O1}&nhom=all`);
    await screen.findByText("PT0001");
    expect(screen.queryByRole("button", { name: "Nhận hàng trả" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Hủy phiếu" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tạo phiếu trả/đổi" })).toBeNull();
  });
});
