// @vitest-environment jsdom
// Khối Vận chuyển trên khung chi tiết đơn (Task 719 phần 2): hiện vận đơn; hủy vận đơn đòi lý do rồi gửi lý do;
// thiếu fulfillment.cancel thì không có nút; đơn đã xác nhận chưa gửi thì có "Gửi hãng".
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  O1,
  SH1,
  grantsOf,
  installFake,
  listItem,
  onlyWrite,
  order,
  renderAt,
  spxQuote,
  spxShipment,
  type Fake,
} from "./donTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.list = [listItem({ label: "awaiting_pickup", status: "confirmed" })];
  fake.orders.set(O1, order({ id: O1, status: "confirmed", label: "awaiting_pickup", currentShipmentId: SH1 }));
  fake.shipment = spxShipment();
});
afterEach(() => {
  cleanup();
});

describe("Khối Vận chuyển", () => {
  it("hiện mã hãng, trạng thái; Hủy vận đơn khóa tới khi có lý do rồi gửi lý do", async () => {
    fake.grants = grantsOf("fulfillment.cancel");
    renderAt(`/don?mo=${O1}&nhom=all`);
    expect(await screen.findByText("SPXVN0418492203")).toBeTruthy();
    expect(screen.getByText("Chờ thu gom")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hủy vận đơn" }));
    const dlg = await screen.findByRole("alertdialog");
    const ok = within(dlg).getByRole("button", { name: "Hủy vận đơn" });
    expect(ok.hasAttribute("disabled")).toBe(true);
    fireEvent.change(within(dlg).getByLabelText("Lý do hủy"), { target: { value: "Đổi hãng" } });
    fireEvent.click(ok);
    expect(await onlyWrite(fake, `/api/v1/shipments/${SH1}/cancel`)).toEqual({ reason: "Đổi hãng" });
  });

  it("thiếu fulfillment.cancel: không có Hủy vận đơn", async () => {
    fake.grants = grantsOf();
    renderAt(`/don?mo=${O1}&nhom=all`);
    await screen.findByText("SPXVN0418492203");
    expect(screen.queryByRole("button", { name: "Hủy vận đơn" })).toBeNull();
  });

  it("đơn đã xác nhận chưa có vận đơn: có Gửi hãng khi có fulfillment.ship", async () => {
    fake.grants = grantsOf("fulfillment.ship");
    fake.orders.set(O1, order({ id: O1, status: "confirmed", label: "confirmed" }));
    fake.shipment = null;
    renderAt(`/don?mo=${O1}&nhom=all`);
    expect(await screen.findByRole("button", { name: "Gửi hãng" })).toBeTruthy();
  });

  it("gửi hãng một đơn mà hãng từ chối (409 giá cũ): khối Vận chuyển báo lý do, không im lặng", async () => {
    fake.grants = grantsOf("fulfillment.ship");
    fake.orders.set(O1, order({ id: O1, status: "confirmed", label: "confirmed" }));
    fake.shipment = null;
    fake.quotes.set(O1, [spxQuote()]);
    fake.shipError = { status: 409, code: "quote_stale" };
    renderAt(`/don?mo=${O1}&nhom=all`);
    fireEvent.click(await screen.findByRole("button", { name: "Gửi hãng" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.click(await within(dlg).findByRole("button", { name: "Gửi 1 đơn" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Giá đã cũ/);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
