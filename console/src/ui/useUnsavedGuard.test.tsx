// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Link, RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { DialogHost, clearDialogs } from "./dialogHost";
import { useUnsavedGuard } from "./useUnsavedGuard";

afterEach(() => {
  act(() => {
    clearDialogs();
  });
  cleanup();
});

function Edit({ dirty }: { dirty: boolean }) {
  useUnsavedGuard(dirty, { count: 3, detail: "Giá bán, tên mẫu, 1 ảnh mới" });
  return (
    <div>
      <p>trang sửa</p>
      <Link to="/khac">đi khác</Link>
      <Link to="/sua?tab=2">đổi bộ lọc</Link>
    </div>
  );
}

function mount(dirty: boolean) {
  const router = createMemoryRouter(
    [
      { path: "/sua", element: <Edit dirty={dirty} /> },
      { path: "/khac", element: <p>trang khác</p> },
    ],
    { initialEntries: ["/sua"] },
  );
  render(
    <>
      <RouterProvider router={router} />
      <DialogHost />
    </>,
  );
  return router;
}

describe("useUnsavedGuard", () => {
  it("không có gì chưa lưu: đi thẳng", async () => {
    mount(false);
    fireEvent.click(screen.getByRole("link", { name: "đi khác" }));
    expect(await screen.findByText("trang khác")).toBeTruthy();
  });
  it("chưa lưu: hỏi, Ở lại giữ trang", async () => {
    const router = mount(true);
    fireEvent.click(screen.getByRole("link", { name: "đi khác" }));
    expect(await screen.findByRole("alertdialog", { name: "Bỏ 3 thay đổi chưa lưu?" })).toBeTruthy();
    expect(screen.getByText("Giá bán, tên mẫu, 1 ảnh mới")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ở lại" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(router.state.location.pathname).toBe("/sua");
    expect(screen.getByText("trang sửa")).toBeTruthy();
  });
  it("chưa lưu: Bỏ thay đổi thì đi tiếp", async () => {
    mount(true);
    fireEvent.click(screen.getByRole("link", { name: "đi khác" }));
    fireEvent.click(await screen.findByRole("button", { name: "Bỏ thay đổi" }));
    expect(await screen.findByText("trang khác")).toBeTruthy();
  });
  it("chỉ đổi bộ lọc trên cùng trang: không hỏi", async () => {
    const router = mount(true);
    fireEvent.click(screen.getByRole("link", { name: "đổi bộ lọc" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(router.state.location.search).toBe("?tab=2");
  });
  it("chưa lưu: đóng thẻ hiện hộp hỏi của trình duyệt; hết chưa lưu thì không", () => {
    const { unmount } = render(
      <RouterProvider router={createMemoryRouter([{ path: "/", element: <Edit dirty /> }])} />,
    );
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    unmount();
    const e2 = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e2);
    expect(e2.defaultPrevented).toBe(false);
  });
});
