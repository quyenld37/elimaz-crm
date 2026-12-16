// @vitest-environment jsdom
// Thanh nhãn nhanh dưới khung chat (mockup ux-1612, như Pancake): mọi nhãn của shop, nhãn đang gắn được tô; bấm để
// gắn hay gỡ; người chỉ xem không có thanh.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { all, conv, tag } from "../inboxTestkit";
import { convFake, detail, renderConversation, stubConversation } from "./conversationTestkit";

afterEach(cleanup);

const T1 = tag(1, { name: "Mua hàng", sort: 2 });
const T2 = tag(2, { name: "Câu hỏi", sort: 1 });

it("nhãn của shop theo thứ tự, nhãn đang gắn bật; bấm nhãn chưa gắn → gắn, bấm nhãn đang gắn → gỡ", async () => {
  const f = stubConversation(convFake({ tags: [T1, T2], detail: detail({ conversation: conv(1, { tags: [T1] }) }) }));
  renderConversation();
  const bar = within(await screen.findByRole("group", { name: "Gắn nhãn nhanh" }));
  expect(bar.getAllByRole("button").map((b) => b.textContent)).toEqual(["Câu hỏi", "Mua hàng"]);
  expect(bar.getByRole("button", { name: "Mua hàng" }).getAttribute("aria-pressed")).toBe("true");
  expect(bar.getByRole("button", { name: "Câu hỏi" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(bar.getByRole("button", { name: "Câu hỏi" }));
  await waitFor(() => {
    expect(f.writes.map((w) => `${w.method} ${w.path}`)).toContain(
      `PUT /api/v1/conversations/${conv(1).id}/tags/${T2.id}`,
    );
  });
  await waitFor(() => {
    expect(bar.getByRole("button", { name: "Mua hàng" }).matches(":disabled")).toBe(false);
  });
  fireEvent.click(bar.getByRole("button", { name: "Mua hàng" }));
  await waitFor(() => {
    expect(f.writes.some((w) => w.method === "DELETE" && w.path.endsWith(`/tags/${T1.id}`))).toBe(true);
  });
});

it("người chỉ xem: không có thanh nhãn nhanh; shop chưa có nhãn: không có thanh", async () => {
  stubConversation(convFake({ tags: [T1], grants: [all("conversation.read")] }));
  renderConversation();
  expect(await screen.findByText("Lý Minh Châu", { exact: false })).toBeTruthy();
  expect(screen.queryByRole("group", { name: "Gắn nhãn nhanh" })).toBeNull();
  cleanup();
  stubConversation(convFake({ tags: [] }));
  renderConversation();
  expect(await screen.findByText("Lý Minh Châu", { exact: false })).toBeTruthy();
  expect(screen.queryByRole("group", { name: "Gắn nhãn nhanh" })).toBeNull();
});

it("shop nhiều nhãn: thanh chỉ có 10 nhãn đầu, báo số nhãn còn lại", async () => {
  const many = Array.from({ length: 13 }, (_, i) => tag(i + 1));
  stubConversation(convFake({ tags: many }));
  renderConversation();
  const bar = within(await screen.findByRole("group", { name: "Gắn nhãn nhanh" }));
  expect(bar.getAllByRole("button")).toHaveLength(10);
  expect(bar.getByText("+3 nhãn ở tab Thông tin")).toBeTruthy();
});
