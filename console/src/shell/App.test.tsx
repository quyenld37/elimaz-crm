// @vitest-environment jsdom
// Task 606: router của App (createBrowserRouter) phải dispose() khi unmount: mount/unmount nhiều lần không để lại
// listener popstate, kể cả dưới StrictMode (effect chạy, dọn, chạy lại) và điều hướng vẫn chạy sau mount.
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMe } from "../api";
import type { Screen } from "../app/nav";
import { App } from "./App";

vi.mock("../api", () => ({ getMe: vi.fn(() => Promise.resolve({ data: { email: "a@b.c", grants: [] } })) }));
vi.mock("../realtime/client", () => ({ createRealtimeClient: () => ({ close: () => undefined }) }));
vi.mock("./apiHealth", () => ({ watchApiLive: () => () => undefined }));

const screens: readonly Screen[] = [];

let added: EventListenerOrEventListenerObject[];
let removed: EventListenerOrEventListenerObject[];

beforeEach(() => {
  added = [];
  removed = [];
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation((type, l, o) => {
    if (type === "popstate") added.push(l);
    add(type, l, o);
  });
  vi.spyOn(window, "removeEventListener").mockImplementation((type, l, o) => {
    if (type === "popstate") removed.push(l);
    remove(type, l, o);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const mountApp = (strict: boolean) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = <App queryClient={qc} screens={screens} />;
  return render(strict ? <StrictMode>{ui}</StrictMode> : ui);
};

describe("App router dispose (Task 606)", () => {
  it("mount/unmount nhiều lần: mọi listener popstate đã thêm đều được gỡ", async () => {
    for (let i = 0; i < 5; i++) {
      const view = mountApp(false);
      await act(async () => {
        await Promise.resolve();
      });
      view.unmount();
    }
    expect(added.length).toBe(5);
    expect(removed.length).toBe(added.length);
    for (const l of added) expect(removed).toContain(l);
  });

  it("StrictMode: không rò listener và router vẫn dùng được sau mount", async () => {
    for (let i = 0; i < 3; i++) {
      const view = mountApp(true);
      await act(async () => {
        await Promise.resolve();
      });
      expect(document.body.textContent).not.toBe("");
      view.unmount();
    }
    expect(added.length).toBeGreaterThan(0);
    expect(removed.length).toBe(added.length);
    for (const l of added) expect(removed).toContain(l);
  });
});

describe("góc tài khoản", () => {
  it("nhân viên không có quyền quản lý nhân viên, không có email: vẫn hiện tên và nhóm của mình", async () => {
    vi.mocked(getMe).mockResolvedValue({
      data: { userId: "u1", email: "", displayName: "Lan Kho", roleName: "Nhân viên kho", grants: [] },
      response: new Response(),
    } as never);
    mountApp(false);
    expect(await screen.findByText("Lan Kho")).toBeTruthy();
    expect(screen.getByText("Nhân viên kho")).toBeTruthy();
  });
});
