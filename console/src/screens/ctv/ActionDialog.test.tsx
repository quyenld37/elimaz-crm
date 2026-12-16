// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionDialog } from "./ActionDialog";

afterEach(cleanup);

describe("ActionDialog", () => {
  it("lỗi không phải lời từ chối (mạng rớt): hiện lỗi, nút bấm lại được, không kẹt đang lưu", async () => {
    const run = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ActionDialog title="Tạo quy tắc" submitLabel="Tạo" run={run} done="Đã tạo" onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Tạo" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: "Tạo" }).hasAttribute("disabled")).toBe(false);
    expect(run).toHaveBeenCalledOnce();
  });
});
