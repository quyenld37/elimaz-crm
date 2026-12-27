// @vitest-environment jsdom
// Khóa kết nối: khóa hiện đúng một lần, đóng hộp là mất khỏi màn và bộ đệm; không bao giờ tự tạo khóa thứ hai.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderScreens, reply } from "../../../app/screenTestkit";
import { KeyBlock } from "./KeyBlock";
import { SITE } from "../siteFixture";

const SECRET = "ek_abcdefghijkl_bi-mat-chi-hien-mot-lan";
const KEY = {
  id: "k1",
  name: "Website chính",
  keyPrefix: "abcdefghijkl",
  permissions: ["web.catalog.read"],
  allowedCidrs: [],
  createdAt: "2026-12-20T03:00:00Z",
  version: 1,
};
const writeText = vi.fn(() => Promise.resolve());

beforeEach(() => {
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator) as object, { clipboard: { writeText } }));
});
afterEach(() => {
  cleanup();
  writeText.mockClear();
  vi.unstubAllGlobals();
});

function open(create: () => Promise<Response>, keys: object[] = []) {
  let posts = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      if (req.method === "POST") {
        posts++;
        return create();
      }
      return Promise.resolve(reply(keys));
    }),
  );
  const view = renderScreens([], "/w", [{ path: "/w", element: <KeyBlock site={SITE} /> }]);
  return { posts: () => posts, view };
}

async function fill() {
  fireEvent.click(await screen.findByRole("button", { name: "Tạo khóa" }));
  fireEvent.change(await screen.findByLabelText("Tên khóa *"), { target: { value: "Website chính" } });
  return screen.getByRole("button", { name: "Tạo khóa" });
}

it("bấm Tạo hai lần chỉ gửi một yêu cầu", async () => {
  const t = open(
    () =>
      new Promise((r) => {
        setTimeout(() => {
          r(reply({ ...KEY, secret: SECRET }, 201));
        }, 20);
      }),
  );
  const go = await fill();
  fireEvent.click(go);
  fireEvent.click(go);
  await screen.findByDisplayValue(SECRET);
  expect(t.posts()).toBe(1);
});

it("đóng khi chưa sao chép thì hỏi lại; sao chép rồi đóng là khóa mất khỏi màn", async () => {
  const t = open(() => Promise.resolve(reply({ ...KEY, secret: SECRET }, 201)));
  fireEvent.click(await fill());
  await screen.findByDisplayValue(SECRET);
  fireEvent.click(screen.getByRole("button", { name: "Xong" }));
  expect(await screen.findByText("Chưa sao chép khóa")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Ở lại" }));
  fireEvent.click(screen.getByRole("button", { name: "Sao chép" }));
  await screen.findByRole("button", { name: "Đã sao chép" });
  expect(writeText).toHaveBeenCalledWith(SECRET);
  fireEvent.click(screen.getByRole("button", { name: "Xong" }));
  await waitFor(() => {
    expect(screen.queryByDisplayValue(SECRET)).toBeNull();
  });
  const cached = [...t.view.qc.getQueryCache().getAll(), ...t.view.qc.getMutationCache().getAll()].map((x) => x.state);
  expect(JSON.stringify(cached)).not.toContain(SECRET);
  expect(document.documentElement.outerHTML).not.toContain(SECRET);
  expect(JSON.stringify(Object.entries(localStorage)) + JSON.stringify(Object.entries(sessionStorage))).not.toContain(
    SECRET,
  );
});

it("mất mạng sau khi gửi thì báo có thể đã tạo, không tự gửi lại", async () => {
  const t = open(() => Promise.reject(new TypeError("Failed to fetch")));
  fireEvent.click(await fill());
  expect(await screen.findByText(/Có thể đã tạo khóa/u)).toBeDefined();
  await new Promise((r) => setTimeout(r, 1300));
  expect(t.posts()).toBe(1);
});

it("thu hồi khóa vừa dùng trong 24 giờ thì nhắc website đang dùng", async () => {
  open(
    () => Promise.resolve(reply({ ...KEY, revokedAt: new Date().toISOString() })),
    [{ ...KEY, lastUsedAt: new Date(Date.now() - 3_600_000).toISOString() }],
  );
  fireEvent.click(await screen.findByRole("button", { name: "Thu hồi Website chính" }));
  expect(await screen.findByText(/Website đang dùng khóa này/u)).toBeDefined();
});
