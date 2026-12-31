// @vitest-environment jsdom
// Hộp "Đã trả khách": số gửi lên phải đúng số trong ô, kể cả khi rời ô thì số thành "170.000".
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { RefundObligation } from "../../api";
import { emptyWrites, meReply, renderScreens, reply, stubApi } from "../../app/screenTestkit";
import { DebtButtons } from "./RefundDebt";

afterEach(cleanup);

const D: RefundObligation = {
  id: "0195f3b2-0062-7000-8000-000000000001",
  orderId: "0195f3b2-0010-7000-8000-000000000001",
  orderCode: "DH1",
  source: "order_excess",
  amount: 200_000,
  paidAmount: 0,
  status: "open",
  createdAt: "2026-12-28T02:00:00Z",
  version: 1,
};

async function openPay() {
  const fake = stubApi(
    emptyWrites(),
    (_, p) =>
      p === "/api/v1/me"
        ? meReply([{ permission: "cash.refunds.record", scope: { type: "all", id: "" } }])
        : reply({ items: [] }),
    () => reply({ ...D, paidAmount: 1 }),
  );
  renderScreens([], "/x", [{ path: "/x", element: <DebtButtons d={D} /> }]);
  fireEvent.click(await screen.findByRole("button", { name: "Đã trả khách" }));
  const box = await screen.findByRole("dialog");
  return { fake, box, input: within(box).getByLabelText<HTMLInputElement>("Số tiền đã trả", { selector: "input" }) };
}
const confirm = (box: HTMLElement) => within(box).getByRole<HTMLButtonElement>("button", { name: "Ghi đã trả" });

it.each([
  ["để nguyên số điền sẵn", null, 200_000],
  ["trả một phần", "170000", 170_000],
  ["gõ có dấu chấm", "170.000", 170_000],
])("%s", async (_, typed, want) => {
  const { fake, box, input } = await openPay();
  if (typed !== null) fireEvent.change(input, { target: { value: typed } });
  fireEvent.blur(input);
  fireEvent.click(confirm(box));
  await waitFor(() => {
    expect(fake.writes[0]?.body).toEqual({ amount: want, reference: "Chuyển khoản", method: "transfer" });
  });
});

it.each(["", "200001", "17.00", "-5", "abc"])("số sai %j: không gửi được", async (typed) => {
  const { box, input } = await openPay();
  fireEvent.change(input, { target: { value: typed } });
  fireEvent.blur(input);
  expect(confirm(box).disabled).toBe(true);
});
