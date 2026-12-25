// @vitest-environment jsdom
// Form nhập dở: Back không làm mất chữ đã gõ khi chưa hỏi; chưa nhập gì thì đi luôn.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { Outlet, RouterProvider, createMemoryRouter } from "react-router";
import { useLeaveGuard } from "./FullDialog";
import { useLeaveBlock, useRouterLeaveBlock } from "./useLeaveBlock";

function Form({ what = "Sản phẩm", label = "Tên" }: { what?: string; label?: string }) {
  const leave = useLeaveGuard(what);
  useLeaveBlock(leave);
  return (
    <>
      <input
        aria-label={label}
        onChange={() => {
          leave.setDirty(true);
        }}
      />
      {leave.ask}
    </>
  );
}

/** Form có popup con mở thêm ở trên, như thêm nhanh danh mục trong form sản phẩm. */
function Nested() {
  const [child, setChild] = useState(false);
  return (
    <>
      <Form />
      <button
        onClick={() => {
          setChild(true);
        }}
      >
        Mở form con
      </button>
      {child && <Form what="Danh mục" label="Tên danh mục" />}
    </>
  );
}

function Shell() {
  useRouterLeaveBlock();
  return <Outlet />;
}

const open = (element = <Form />) => {
  const router = createMemoryRouter(
    [
      {
        element: <Shell />,
        children: [
          { path: "/truoc", element: null },
          { path: "/form", element },
        ],
      },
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

const discard = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Thoát không lưu" }));
    await Promise.resolve();
  });
const typeChild = () => {
  fireEvent.click(screen.getByRole("button", { name: "Mở form con" }));
  fireEvent.change(screen.getByLabelText("Tên danh mục"), { target: { value: "Váy" } });
};

it("chỉ form con nhập dở: Back vẫn hỏi, đúng tên form con", async () => {
  const router = open(<Nested />);
  typeChild();
  expect(unload()).toBe(true);
  await act(() => router.navigate(-1));
  expect(router.state.location.pathname).toBe("/form");
  expect(screen.getByText("Danh mục có thay đổi chưa lưu")).toBeTruthy();
  await discard();
  expect(router.state.location.pathname).toBe("/truoc");
});

it("cả form cha và con nhập dở: hỏi con rồi hỏi cha, đồng ý cả hai mới đi", async () => {
  const router = open(<Nested />);
  type();
  typeChild();
  await act(() => router.navigate(-1));
  await discard();
  expect(router.state.location.pathname).toBe("/form");
  expect(screen.getByText("Sản phẩm có thay đổi chưa lưu")).toBeTruthy();
  await discard();
  expect(router.state.location.pathname).toBe("/truoc");
});
