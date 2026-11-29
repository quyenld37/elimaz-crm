// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Banner, Notice } from "./Notice";

afterEach(cleanup);

describe("Notice", () => {
  it.each(["info", "ok", "warn"] as const)("%s là status (không ngắt lời trình đọc)", (tone) => {
    render(<Notice tone={tone}>Nội dung</Notice>);
    expect(screen.getByRole("status").className).toContain(`ui-notice-${tone}`);
  });
  it("err là alert, có tiêu đề và nút Thử lại", () => {
    const onClick = vi.fn();
    render(
      <Notice tone="err" title="Không tải được tồn kho." action={{ label: "Thử lại", onClick }}>
        Mất kết nối máy chủ.
      </Notice>,
    );
    const box = screen.getByRole("alert");
    expect(box.textContent).toContain("Không tải được tồn kho.");
    expect(box.textContent).toContain("Mất kết nối máy chủ.");
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("Notice việc phụ", () => {
  it("có hai nút: việc chính và việc phụ, mỗi nút gọi đúng hàm của nó", () => {
    const retry = vi.fn();
    const close = vi.fn();
    render(
      <Notice
        tone="err"
        title="Chưa nối được."
        action={{ label: "Thử lại", onClick: retry }}
        secondaryAction={{ label: "Đóng", onClick: close }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    expect(close).toHaveBeenCalledTimes(1);
    expect(retry).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

describe("Banner", () => {
  it("băng có nút hành động", () => {
    const onClick = vi.fn();
    render(<Banner action={{ label: "Kết nối lại", onClick }}>Page ELIMAZ mất quyền.</Banner>);
    expect(screen.getByRole("status").textContent).toContain("Page ELIMAZ mất quyền.");
    fireEvent.click(screen.getByRole("button", { name: "Kết nối lại" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
