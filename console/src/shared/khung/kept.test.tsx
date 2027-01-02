// @vitest-environment jsdom
// Sang màn khác rồi Back: danh sách còn ô tìm, trang, dòng tích, chỗ cuộn. Mở lại từ menu thì danh sách mới tinh.
import { act, cleanup, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, expect, it } from "vitest";
import { keptState, useKeptScroll } from "./kept";
import { usePickedCursors } from "./listState";

const useText = keptState("");
let list: { type: (v: string) => void; pages: ReturnType<typeof usePickedCursors> };

function List() {
  const [text, setText] = useText();
  const pages = usePickedCursors({ text });
  const box = useKeptScroll(pages.key + (pages.cursor ?? ""), true);
  useEffect(() => {
    list = { type: setText, pages };
  });
  return (
    <div ref={box} data-testid="box" style={{ overflowY: "auto" }}>
      {[text, ...pages.cursors, ...pages.picked].join(" ")}
    </div>
  );
}

const start = () => {
  const router = createMemoryRouter(
    [
      { path: "/don", element: <List /> },
      { path: "/hoa-don", element: null },
    ],
    { initialEntries: ["/don"] },
  );
  render(<RouterProvider router={router} />);
  return (to: string | number) => act(() => (typeof to === "number" ? router.navigate(to) : router.navigate(to)));
};
const box = () => screen.getByTestId("box");

afterEach(cleanup);

const look = () => {
  act(() => {
    list.type("lan");
  });
  act(() => {
    list.pages.goTo(["trang-2"]);
  });
  act(() => {
    list.pages.toggle("dong-7", true);
  });
  box().scrollTop = 640;
};

it("Back về: còn chữ tìm, trang, dòng tích, chỗ cuộn", async () => {
  const go = start();
  look();
  await go("/hoa-don");
  await go(-1);
  expect(box().textContent).toBe("lan trang-2 dong-7");
  expect(box().scrollTop).toBe(640);
});

it("mở khung trên đường link rồi mới sang màn khác: Back hai lần vẫn còn", async () => {
  const go = start();
  look();
  await go("/don?don=1");
  await go("/hoa-don");
  await go(-1);
  expect(box().scrollTop).toBe(640);
  await go(-1);
  expect(box().textContent).toBe("lan trang-2 dong-7");
  expect(box().scrollTop).toBe(640);
});

it("lùi thẳng hai bước về danh sách vẫn còn", async () => {
  const go = start();
  look();
  await go("/don?don=1");
  await go("/hoa-don");
  await go(-2);
  expect(box().textContent).toBe("lan trang-2 dong-7");
  expect(box().scrollTop).toBe(640);
});

it("bấm lại mục menu: danh sách mới tinh", async () => {
  const go = start();
  look();
  await go("/hoa-don");
  await go("/don");
  expect(box().textContent).toBe("");
  expect(box().scrollTop).toBe(0);
});

it("đổi trang: cuộn về đầu", () => {
  start();
  look();
  act(() => {
    list.pages.goTo(["trang-2", "trang-3"]);
  });
  expect(box().scrollTop).toBe(0);
});
