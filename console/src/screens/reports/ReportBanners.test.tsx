// @vitest-environment jsdom
// Thanh trạng thái của báo cáo (Task 601): đang tải dùng khung xương của ui/ (hiện sau 0,3 s), lỗi tải có Thử lại, lần
// chạy nền lỗi có Thử lại, báo cáo hỏng nói rõ kèm gợi ý.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SKELETON_DELAY_MS } from "../../ui";
import { ReportBanners } from "./ReportBanners";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const rep = (phase: "loading" | "error" | "background" | "failed", message: string | null = null) => ({
  phase,
  message,
  reload: vi.fn(),
  retryRun: vi.fn(),
});
const show = (r: ReturnType<typeof rep>) =>
  render(
    <MemoryRouter>
      <ReportBanners rep={r} failedHint="Thu hẹp kỳ." />
    </MemoryRouter>,
  );

describe("ReportBanners", () => {
  it("đang tải: nhãn cho trình đọc màn hình chỉ hiện sau ngưỡng khung xương", () => {
    show(rep("loading"));
    expect(screen.queryByText("Đang tải số liệu…")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(SKELETON_DELAY_MS);
    });
    expect(screen.getByText("Đang tải số liệu…")).toBeTruthy();
    expect(screen.getByRole("status").getAttribute("aria-busy")).toBe("true");
  });

  it("lỗi tải: tiêu đề, câu lỗi và Thử lại gọi reload", () => {
    const r = rep("error", "Không kết nối được máy chủ.");
    show(r);
    expect(screen.getByRole("alert").textContent).toContain("Không tải được báo cáo.");
    expect(screen.getByRole("alert").textContent).toContain("Không kết nối được máy chủ.");
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(r.reload).toHaveBeenCalledTimes(1);
  });

  it("chạy nền không tạo được: câu lỗi và Thử lại gọi retryRun", () => {
    const r = rep("background", "Không tạo được lần chạy nền.");
    show(r);
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(r.retryRun).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toContain("Không tạo được lần chạy nền.");
  });

  it("báo cáo chạy nền hỏng: câu lỗi kèm gợi ý, không có Thử lại", () => {
    show(rep("failed", "Báo cáo chạy quá lâu."));
    expect(screen.getByRole("alert").textContent).toContain("Báo cáo chạy quá lâu.");
    expect(screen.getByRole("alert").textContent).toContain("Thu hẹp kỳ.");
    expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();
  });
});
