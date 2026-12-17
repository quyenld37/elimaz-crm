// Thao tác chung của test DetailDialog trên danh sách (Task 714): chờ hộp mở đúng bản ghi, đóng bằng ✕, Quay lại.
// Hộp modal ẩn phần dưới khỏi trình đọc màn hình: tìm dòng danh sách phía sau thì dùng `{ hidden: true }`.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect } from "vitest";

interface TestRouter {
  navigate: (delta: number) => Promise<void>;
  state: { location: { pathname: string; search: string } };
}

/** Chờ hộp `dialog` mở và đầu hộp (h1) là `heading`; trả hộp. */
export async function openedDetail(dialog: string, heading: string | RegExp): Promise<HTMLElement> {
  const dlg = await screen.findByRole("dialog", { name: dialog });
  expect(await within(dlg).findByRole("heading", { name: heading, level: 1 })).toBeTruthy();
  return dlg;
}

/** Chờ không còn hộp nào. */
export async function noDialog(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });
}

/** Bấm ✕ ("Đóng hộp") và chờ hộp đóng. */
export async function closeDetail(dlg: HTMLElement): Promise<void> {
  fireEvent.click(within(dlg).getByRole("button", { name: "Đóng hộp" }));
  await noDialog();
}

/** Bấm Quay lại của trình duyệt và chờ hộp đóng. */
export async function backCloses(router: TestRouter): Promise<void> {
  await act(() => router.navigate(-1));
  await noDialog();
}

/** Hộp mở ngay trên danh sách: route vẫn là `pathname`, tham số là `search`; trong hộp không có đường dẫn (breadcrumb). */
export function expectOnList(router: TestRouter, dlg: HTMLElement, pathname: string, search: string): void {
  expect(router.state.location.pathname).toBe(pathname);
  expect(router.state.location.search).toBe(search);
  expect(within(dlg).queryByRole("navigation", { name: "Đường dẫn" })).toBeNull();
}
