// Dùng chung cho test màn của quầy: dọn màn, API giả và dữ liệu lưu trên máy sau mỗi test.
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

export const grant = (permission: string) => ({ permission, scope: { type: "all" as const, id: "" } });

/** Gọi một lần ở đầu tệp test. */
export function cleanScreenAfterEach(): void {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
}
