// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionMenu } from "./ActionMenu";

afterEach(cleanup);

function setup() {
  const sua = vi.fn();
  const xoa = vi.fn();
  const khoa = vi.fn();
  render(
    <ActionMenu
      label="Thao tác đơn DH001"
      items={[
        { label: "Sửa", onSelect: sua },
        { label: "Đổi địa chỉ giao", onSelect: khoa, disabledReason: "Đơn đã gửi hãng" },
        { label: "Xóa", onSelect: xoa, danger: true },
      ]}
    />,
  );
  return { sua, xoa, khoa };
}

describe("ActionMenu", () => {
  it("đóng lúc đầu; bấm mở, focus vào mục đầu; chọn mục chạy việc và đóng", () => {
    const { sua } = setup();
    const trigger = screen.getByRole("button", { name: "Thao tác đơn DH001" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Sửa" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sửa" }));
    expect(sua).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("mục khóa nói lý do và không chạy; menu vẫn mở", () => {
    const { khoa } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Thao tác đơn DH001" }));
    const item = screen.getByRole("menuitem", { name: /Đổi địa chỉ giao/ });
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Đơn đã gửi hãng")).toBeTruthy();
    fireEvent.click(item);
    expect(khoa).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("↑ ↓ đi vòng qua các mục không khóa; Escape đóng và trả focus", () => {
    setup();
    const trigger = screen.getByRole("button", { name: "Thao tác đơn DH001" });
    fireEvent.click(trigger);
    const menu = screen.getByRole("menu");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Xóa" }));
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Sửa" }));
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Xóa" }));
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("bấm ra ngoài thì đóng", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Thao tác đơn DH001" }));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("Task 621: nút chữ (triggerText) thay ⋯; mục đang chọn có aria-current; chọn mục chạy việc", () => {
    const xong = vi.fn();
    render(
      <ActionMenu
        label="Trạng thái hội thoại"
        triggerText="Đang mở"
        items={[
          { label: "Đang mở", onSelect: vi.fn(), current: true },
          { label: "Xong", onSelect: xong },
        ]}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Trạng thái hội thoại" });
    expect(trigger.textContent).toBe("Đang mở ▾");
    fireEvent.click(trigger);
    expect(screen.getByRole("menuitem", { name: "Đang mở" }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("menuitem", { name: "Xong" }).getAttribute("aria-current")).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Xong" }));
    expect(xong).toHaveBeenCalledTimes(1);
  });
});
