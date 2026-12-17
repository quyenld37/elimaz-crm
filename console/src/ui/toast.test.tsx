// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOAST_MAX, TOAST_MS, TOAST_UNDO_MS, ToastHost, clearToasts, toast } from "./toast";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  act(() => {
    clearToasts();
  });
  cleanup();
  vi.useRealTimers();
});

// Sonner (Task 704) vẽ thông báo sau một nhịp, và gỡ khỏi trang sau hiệu ứng tắt (~200ms) kể từ lúc hết giờ hay bấm đóng.
const EXIT_MS = 300;
const tick = () => {
  act(() => {
    vi.advanceTimersByTime(0);
  });
};
// Hai nhịp: React chạy hiệu ứng (đặt hẹn giờ gỡ) sau mỗi act, nên một lần tua không tới hẹn giờ đặt trong lần đó.
const exit = () => {
  for (let i = 0; i < 2; i++)
    act(() => {
      vi.advanceTimersByTime(EXIT_MS);
    });
};

describe("toast", () => {
  it("thông báo thường tự tắt sau 5 giây", () => {
    render(<ToastHost />);
    act(() => {
      toast("Đã lưu sản phẩm DAM0123");
    });
    tick();
    expect(screen.getByRole("status").textContent).toContain("Đã lưu sản phẩm DAM0123");
    act(() => {
      vi.advanceTimersByTime(TOAST_MS - 1);
    });
    expect(screen.queryByRole("status")).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    exit();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("có Hoàn tác: giữ 10 giây, bấm chạy việc và tắt", () => {
    const undo = vi.fn();
    render(<ToastHost />);
    act(() => {
      toast("Đã xóa 3 mã giảm giá", { action: { label: "Hoàn tác", onClick: undo } });
    });
    tick();
    act(() => {
      vi.advanceTimersByTime(TOAST_MS + 1000);
    });
    expect(screen.queryByRole("status")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hoàn tác" }));
    expect(undo).toHaveBeenCalledTimes(1);
    exit();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("Hoàn tác hết hạn sau 10 giây thì biến mất, không còn gọi được", () => {
    render(<ToastHost />);
    act(() => {
      toast("Đã xóa", { action: { label: "Hoàn tác", onClick: vi.fn() } });
      vi.advanceTimersByTime(TOAST_UNDO_MS);
    });
    exit();
    expect(screen.queryByRole("button", { name: "Hoàn tác" })).toBeNull();
  });

  it("lỗi không tự tắt; có Thử lại; đóng bằng ×", () => {
    const retry = vi.fn();
    render(<ToastHost />);
    act(() => {
      toast("Chưa lưu được: mất mạng", { tone: "err", action: { label: "Thử lại", onClick: retry } });
      vi.advanceTimersByTime(60_000);
    });
    tick();
    expect(screen.getByRole("alert").textContent).toContain("Chưa lưu được");
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(retry).toHaveBeenCalledTimes(1);
    act(() => {
      toast("Lỗi khác", { tone: "err" });
    });
    tick();
    // Hai lỗi đang hiện: đóng cả hai bằng ×.
    for (const x of screen.getAllByRole("button", { name: "Đóng thông báo" })) fireEvent.click(x);
    exit();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("tối đa 3 thông báo cùng lúc, cái cũ nhất nhường chỗ", () => {
    render(<ToastHost />);
    act(() => {
      for (let i = 1; i <= TOAST_MAX + 1; i++) toast(`tin ${String(i)}`);
    });
    tick();
    exit();
    expect(screen.queryByText("tin 1")).toBeNull();
    expect(screen.getByText("tin 2")).toBeTruthy();
    expect(screen.getByText(`tin ${String(TOAST_MAX + 1)}`)).toBeTruthy();
  });

  it("tin đã bị nhường chỗ không để lại hẹn giờ tắt nhầm tin khác", () => {
    render(<ToastHost />);
    act(() => {
      toast("cũ");
      vi.advanceTimersByTime(TOAST_MS - 100);
      toast("mới", { durationMs: 0 });
      vi.advanceTimersByTime(200);
    });
    exit();
    expect(screen.queryByText("cũ")).toBeNull();
    expect(screen.getByText("mới")).toBeTruthy();
  });
});
