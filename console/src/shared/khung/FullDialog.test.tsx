// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FullDialog } from "./FullDialog";

const listeners = new Set<() => void>();
const resize = (width: number) => {
  act(() => {
    vi.stubGlobal("innerWidth", width);
    for (const l of [...listeners]) l();
  });
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return window.innerWidth < 768;
    },
    media: query,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  }));
});
afterEach(() => {
  cleanup();
  listeners.clear();
  vi.unstubAllGlobals();
});

it.each([
  ["xoay ngang", 390, 844],
  ["xoay dọc", 844, 390],
])("%s máy khi đang nhập thì chữ đã gõ còn nguyên", (_, from, to) => {
  resize(from);
  render(
    <FullDialog title="Nhập kho" text="" onClose={() => undefined}>
      <input aria-label="Ghi chú" />
    </FullDialog>,
  );
  fireEvent.change(screen.getByLabelText("Ghi chú"), { target: { value: "đang gõ" } });
  resize(to);
  expect(screen.getByLabelText<HTMLInputElement>("Ghi chú").value).toBe("đang gõ");
});
