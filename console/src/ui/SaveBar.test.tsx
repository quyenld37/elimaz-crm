// @vitest-environment jsdom
// SaveBar hỏi khi rời trang (Task 634; mockup bộ component mục 8 "Thanh lưu", mục 9 bước 5): bật `leaveGuard` thì đổi
// trang khi còn thay đổi chưa lưu hỏi "Bỏ N thay đổi chưa lưu?" (useUnsavedGuard).
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearDialogs } from "./dialogHost";
import { answerStay, mountGuarded } from "./guardTestkit";
import { SaveBar } from "./SaveBar";

afterEach(() => {
  act(() => {
    clearDialogs();
  });
  cleanup();
});

function mount(bar: ReactNode) {
  return mountGuarded(
    <div>
      <Link to="/khac">đi khác</Link>
      {bar}
    </div>,
  );
}

describe("SaveBar leaveGuard", () => {
  it("còn thay đổi: rời trang thì hỏi kèm số thay đổi và chi tiết; Ở lại giữ trang", async () => {
    const router = mount(<SaveBar dirty dirtyCount={3} leaveGuard={{ detail: "Giá bán, tên mẫu" }} onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole("link", { name: "đi khác" }));
    expect(await screen.findByRole("alertdialog", { name: "Bỏ 3 thay đổi chưa lưu?" })).toBeTruthy();
    expect(screen.getByText("Giá bán, tên mẫu")).toBeTruthy();
    await answerStay();
    expect(router.state.location.pathname).toBe("/sua");
  });

  it("Bỏ thay đổi thì đi tiếp", async () => {
    mount(<SaveBar dirty dirtyCount={1} leaveGuard onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole("link", { name: "đi khác" }));
    await screen.findByRole("alertdialog", { name: "Bỏ 1 thay đổi chưa lưu?" });
    fireEvent.click(screen.getByRole("button", { name: "Bỏ thay đổi" }));
    expect(await screen.findByText("trang khác")).toBeTruthy();
  });

  it("không có thay đổi, hay không bật leaveGuard: đi thẳng không hỏi", async () => {
    mount(<SaveBar dirty={false} leaveGuard onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole("link", { name: "đi khác" }));
    expect(await screen.findByText("trang khác")).toBeTruthy();
    cleanup();
    mount(<SaveBar dirty dirtyCount={2} onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole("link", { name: "đi khác" }));
    expect(await screen.findByText("trang khác")).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
