// @vitest-environment jsdom
// SĐT đang che ở khối Khách: chỉ là chữ, không có nút gọi hay sao chép số có dấu *.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ConversationCustomerCard, ConversationDetail } from "../../../api";
import { renderScreens, reply } from "../../../app/screenTestkit";
import { P1, account, conv } from "../inboxTestkit";
import { CustomerSection } from "./CustomerSection";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("một số che, một số đủ: chỉ số đủ gọi và sao chép được", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(reply({ items: [] }))),
  );
  const card = {
    customer: { ...conv(1).customer, phones: ["******0001", "0900000002"], tags: [] },
    recentOrders: [],
  } as unknown as ConversationCustomerCard;
  const detail = { conversation: conv(1), page: account(P1, "Trang") } as ConversationDetail;
  renderScreens([], "/x", [
    { path: "/x", element: <CustomerSection card={card} detail={detail} can={(p) => p === "customer.read"} /> },
  ]);
  expect((await screen.findByText("******0001")).closest("a")).toBeNull();
  expect(screen.getAllByRole("button", { name: /^Sao chép số/ })).toHaveLength(1);
  expect(document.querySelectorAll('a[href^="tel:"]')).toHaveLength(1);
  expect(document.querySelector('a[href*="*"]')).toBeNull();
});

it.each([
  [["customer.read"], 0],
  [["customer.read", "customer.detail"], 1],
])("quyền %j: nút Mở hồ sơ hiện %d", async (perms, n) => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(reply({ items: [] }))),
  );
  const card = {
    customer: { ...conv(1).customer, phones: ["0900000002"], tags: [] },
    recentOrders: [],
  } as unknown as ConversationCustomerCard;
  const detail = { conversation: conv(1), page: account(P1, "Trang") } as ConversationDetail;
  renderScreens([], "/x", [
    { path: "/x", element: <CustomerSection card={card} detail={detail} can={(p) => perms.includes(p)} /> },
  ]);
  await screen.findByRole("button", { name: /^Sao chép số/ });
  expect(screen.queryAllByRole("link", { name: "Mở hồ sơ" })).toHaveLength(n);
});
