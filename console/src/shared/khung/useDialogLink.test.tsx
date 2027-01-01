// @vitest-environment jsdom
// Khung trên đường link của danh sách: Back và nút Đóng đều về danh sách, không nhảy sang màn đứng trước.
import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { Outlet, RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it } from "vitest";
import { useLeaveGuard } from "./FullDialog";
import { useDialogLink, usePeekLink } from "./useDialogLink";
import { useLeaveBlock, useRouterLeaveBlock } from "./useLeaveBlock";

const OPENERS = ["don", "moi"];
const INSIDE = ["tab"];
type SetLink = ReturnType<typeof useDialogLink>[1];
let set: SetLink;
let leave: ReturnType<typeof useLeaveGuard> | undefined;
let dirty = false;

function Form() {
  const guard = useLeaveGuard("Đơn");
  useLeaveBlock(guard);
  // Như useReport: mỗi lần vẽ lại đều báo còn chữ dở.
  useEffect(() => {
    guard.setDirty(dirty);
    leave = guard;
  });
  return guard.ask;
}
function List() {
  const [sp, change] = useDialogLink(OPENERS, INSIDE);
  useEffect(() => {
    set = change;
  });
  return sp.has("moi") ? <Form /> : null;
}
/** Hai component cùng đọc một đường link, như hồ sơ CTV và chi tiết đơn mở chồng. */
let peek: SetLink;
function Peek() {
  const [, change] = usePeekLink();
  useEffect(() => {
    peek = change;
  });
  return null;
}
function Stacked() {
  const [, change] = usePeekLink();
  useEffect(() => {
    set = change;
  });
  return <Peek />;
}
function Shell() {
  useRouterLeaveBlock();
  return <Outlet />;
}

const start = async (state?: unknown, at = "/list?loc=a") => {
  const router = createMemoryRouter(
    [
      {
        element: <Shell />,
        children: [
          { path: "/truoc", element: null },
          { path: "/list", element: <List /> },
          { path: "/chong", element: <Stacked /> },
        ],
      },
    ],
    { initialEntries: ["/truoc"] },
  );
  render(<RouterProvider router={router} />);
  await act(() => router.navigate(at, { state }));
  const go = async (patch: Record<string, string>) => {
    await act(async () => {
      set(patch);
      await Promise.resolve();
    });
  };
  const back = () => act(() => router.navigate(-1));
  return { router, go, back, here: () => router.state.location.pathname + router.state.location.search };
};

beforeEach(() => {
  dirty = false;
  leave = undefined;
  window.matchMedia = () =>
    ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList;
});
afterEach(cleanup);

it("Back khi khung đang mở, đã đổi tab: về danh sách, giữ bộ lọc", async () => {
  const { go, back, here } = await start();
  await go({ don: "1", tab: "" });
  await go({ tab: "gui" });
  expect(here()).toBe("/list?loc=a&don=1&tab=gui");
  await back();
  expect(here()).toBe("/list?loc=a");
});

it("đóng bằng nút: về danh sách, không để lại bước thừa; gọi đóng hai lần không lùi quá", async () => {
  const { go, back, here } = await start();
  await go({ don: "1" });
  await act(async () => {
    set({ don: "", tab: "" });
    set({ don: "", tab: "" });
    await Promise.resolve();
  });
  expect(here()).toBe("/list?loc=a");
  await back();
  expect(here()).toBe("/truoc");
});

it("bấm đúp một dòng chỉ thêm một bước", async () => {
  const { back, here } = await start();
  await act(async () => {
    set({ don: "1" });
    set({ don: "1" });
    await Promise.resolve();
  });
  await back();
  expect(here()).toBe("/list?loc=a");
});

it("đổi bộ lọc không thêm bước", async () => {
  const { go, back, here } = await start();
  await go({ loc: "b" });
  expect(here()).toBe("/list?loc=b");
  await back();
  expect(here()).toBe("/truoc");
});

it("lưu đơn mới, bỏ lọc rồi đóng: đứng ở danh sách đã bỏ lọc, không về bộ lọc cũ", async () => {
  const { go, here } = await start();
  await go({ moi: "1" });
  await go({ moi: "", don: "2", loc: "" });
  await go({ don: "", tab: "" });
  expect(here()).toBe("/list");
});

it("mở từ màn khác: giữ dấu của màn đó khi đổi tab, đóng thì không tự lùi", async () => {
  const { router, go, here } = await start({ dongVe: true }, "/list?don=1");
  await go({ tab: "gui" });
  expect(router.state.location.state).toEqual({ dongVe: true });
  await go({ don: "", tab: "" });
  expect(here()).toBe("/list");
});

it("form còn chữ dở: Back thì hỏi; đã đồng ý thoát ở nút Đóng thì không hỏi lần hai", async () => {
  const { router, go, back, here } = await start();
  dirty = true;
  await go({ moi: "1" });
  await back();
  expect(here()).toBe("/list?loc=a&moi=1");
  expect(leave?.ask).toBeTruthy();
  await act(async () => {
    leave?.setDirty(false);
    set({ moi: "" });
    // Form kịp vẽ lại và báo còn chữ dở trước khi trình duyệt lùi xong.
    leave?.setDirty(true);
    await Promise.resolve();
  });
  expect(here()).toBe("/list?loc=a");
  expect(router.state.location.pathname).toBe("/list");
});

it("đã sang màn khác: việc chạy nền xong trễ không lùi trang", async () => {
  const { router, go, here } = await start();
  await go({ don: "1" });
  const late = set;
  await act(() => router.navigate("/truoc"));
  await act(async () => {
    late({ don: "" });
    await Promise.resolve();
  });
  expect(here()).toBe("/truoc");
});

it("hai khung chồng nhau: đóng khung trên còn khung dưới, đóng khung dưới mới về danh sách", async () => {
  const { go, back, here } = await start(undefined, "/chong?loc=a");
  const top = (patch: Record<string, string>) =>
    act(async () => {
      peek(patch);
      await Promise.resolve();
    });
  await go({ ctv: "1" });
  await top({ don: "2", tab: "" });
  expect(here()).toBe("/chong?loc=a&ctv=1&don=2");
  await top({ don: "", tab: "" });
  expect(here()).toBe("/chong?loc=a&ctv=1");
  await go({ ctv: "", the: "" });
  expect(here()).toBe("/chong?loc=a");
  await back();
  expect(here()).toBe("/truoc");
});
