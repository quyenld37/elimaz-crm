// Dùng trong test của useUnsavedGuard và SaveBar `leaveGuard` (Task 634): trang "/sua" đặt trong router dạng dữ liệu
// (useBlocker cần), trang "/khac" để đi tới, kèm DialogHost cho hộp hỏi.
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { DialogHost } from "./dialogHost";

export function mountGuarded(page: ReactNode) {
  const router = createMemoryRouter(
    [
      { path: "/sua", element: page },
      { path: "/khac", element: <p>trang khác</p> },
    ],
    { initialEntries: ["/sua"] },
  );
  render(
    <>
      <RouterProvider router={router} />
      <DialogHost />
    </>,
  );
  return router;
}

/** Bấm "Ở lại" trong hộp hỏi đang mở và chờ router xử lý xong. */
export async function answerStay(): Promise<void> {
  fireEvent.click(screen.getByRole("button", { name: "Ở lại" }));
  await act(async () => {
    await Promise.resolve();
  });
}
