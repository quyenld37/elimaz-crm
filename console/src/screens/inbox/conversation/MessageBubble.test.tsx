// @vitest-environment jsdom
// Bài viết Facebook tự gắn vào tin riêng (loại fallback) là liên kết, không phải tệp.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { ChatMessage } from "../../../api";
import { renderScreens } from "../../../app/screenTestkit";
import { convId } from "../inboxTestkit";
import { MessageBubble } from "./MessageBubble";

afterEach(cleanup);

it.each([
  ["fallback", "Mở liên kết"],
  ["file", "Mở tệp"],
])("đính kèm loại %s: nút %s", async (type, label) => {
  const m = {
    id: "t-1",
    conversationId: convId(1),
    direction: "out",
    kind: "message",
    origin: "page_external",
    body: "Dạ còn ạ",
    sentAt: "2026-12-27T16:03:00Z",
    attachments: [{ type, status: "link", url: "https://facebook.com/x" }],
  } as unknown as ChatMessage;
  const placed = { m, day: null, cont: false, last: true };
  const page = <MessageBubble placed={placed} channel="Facebook" pancake="https://pancake.vn/1" canReply />;
  renderScreens([], "/x", [{ path: "/x", element: page }]);
  expect((await screen.findByRole("link", { name: label })).getAttribute("href")).toBe("https://facebook.com/x");
});

it("dòng Facebook tự chèn khi nhắn riêng từ bình luận: một chú thích nhỏ, không như tin của shop", async () => {
  const url = "https://facebook.com/100/posts/200/?comment_id=300";
  const m = {
    id: "t-2",
    conversationId: convId(1),
    direction: "out",
    kind: "message",
    origin: "page_external",
    body: `Bạn đang phản hồi bình luận của người dùng về bài viết trên Trang của mình. Xem bình luận.(${url})`,
    sentAt: "2027-01-01T07:48:21Z",
    attachments: [],
  } as unknown as ChatMessage;
  const placed = { m, day: null, cont: false, last: true };
  const page = <MessageBubble placed={placed} channel="Facebook" pancake="https://pancake.vn/1" canReply />;
  renderScreens([], "/x", [{ path: "/x", element: page }]);
  expect((await screen.findByRole("link", { name: "Xem bình luận" })).getAttribute("href")).toBe(url);
  expect(screen.getByText(/Nhắn riêng từ bình luận/)).toBeTruthy();
  expect(screen.queryByText("Gửi ngoài CRM")).toBeNull();
  expect(screen.queryByText(/Bạn đang phản hồi/)).toBeNull();
});
