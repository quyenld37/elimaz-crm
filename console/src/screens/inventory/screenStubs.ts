// Phần jsdom thiếu mà màn Kho cần, cho test dựng cả màn.
import { vi } from "vitest";

export function stubScreen() {
  // Màn máy tính (1600 px): bảng đủ cột.
  vi.stubGlobal("innerWidth", 1600);
  Element.prototype.scrollTo = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal(
    "ResizeObserver",
    vi.fn(function () {
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    }),
  );
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}
