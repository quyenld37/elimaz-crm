// @vitest-environment jsdom
// Form nhập dở: Back không làm mất chữ đã gõ khi chưa hỏi; chưa nhập gì thì đi luôn.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RouterProvider, createMemoryRouter } from "react-router";
import { useLeaveGuard } from "../../shared/khung";
import { useLeaveBlock } from "./useLeaveBlock";

function Form() {
  const leave = useLeaveGuard("Sản phẩm");
  useLeaveBlock(leave);
  return (
    <>
      <input
        aria-label="Tên"
        onChange={() => {
          leave.setDirty(true);
        }}
      />
      {leave.ask}
    </>
  );
}

const open = () => {
  const router = createMemoryRouter(
    [
      { path: "/truoc", element: null },
      { path: "/form", element: <Form /> },
    ],
    { initialEntries: ["/truoc", "/form"] },
  );
  render(<RouterProvider router={router} />);
  return router;
};
const type = () => fireEvent.change(screen.getByLabelText("Tên"), { target: { value: "Áo" } });
const unload = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

beforeEach(() => {
  window.matchMedia = (query) =>
    ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as MediaQueryList;
});
afterEach(cleanup);

it("chưa nhập gì: Back đi luôn, tải lại không bị hỏi", async () => {
  const router = open();
  expect(unload()).toBe(false);
  await act(() => router.navigate(-1));
  expect(router.state.location.pathname).toBe("/truoc");
});

it("nhập dở: Back thì hỏi; Tiếp tục sửa ở lại, Thoát không lưu mới đi", async () => {
  const router = open();
  type();
  expect(unload()).toBe(true);
  await act(() => router.navigate(-1));
  expect(router.state.location.pathname).toBe("/form");
  fireEvent.click(screen.getByRole("button", { name: "Tiếp tục sửa" }));
  expect(screen.queryByText("Sản phẩm có thay đổi chưa lưu")).toBeNull();

  await act(() => router.navigate(-1));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Thoát không lưu" }));
    await Promise.resolve();
  });
  expect(router.state.location.pathname).toBe("/truoc");
});
