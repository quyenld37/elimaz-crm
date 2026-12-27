// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { renderScreens } from "../../../app/screenTestkit";
import { PostCard } from "./PostCard";

afterEach(cleanup);

it.each([
  ["máy chủ chưa đọc được bài", {}, "Chưa đọc được bài viết"],
  ["bài đã đọc, không có chữ", { postedAt: "2026-12-20T03:00:00Z" }, "Bài viết không có chữ"],
  ["bài có chữ", { snippet: "Đầm công sở về thêm màu" }, "Đầm công sở về thêm màu"],
])("%s", async (_, post, text) => {
  renderScreens([], "/x", [{ path: "/x", element: <PostCard conversationId="c1" post={{ id: "p1", ...post }} /> }]);
  expect(await screen.findByText(text)).toBeTruthy();
});
