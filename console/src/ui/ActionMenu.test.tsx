// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  it("đóng lúc đầu; bấm mở (focus vào menu, ↓ tới mục đầu); chọn mục chạy việc và đóng", () => {
    const { sua } = setup();
    const trigger = screen.getByRole("button", { name: "Thao tác đơn DH001" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(trigger);
    // Radix (DropdownMenu của shadcn, Task 704): mở bằng chuột thì focus vào khung menu; ↓ tới mục đầu.
    expect(document.activeElement).toBe(screen.getByRole("menu"));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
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

  it("↑ ↓ đi vòng qua các mục không khóa; Escape đóng và trả focus", async () => {
    setup();
    const trigger = screen.getByRole("button", { name: "Thao tác đơn DH001" });
    fireEvent.click(trigger);
    // Phím gửi vào chỗ đang có focus, như trên trình duyệt; Radix dời focus sau một nhịp.
    const key = async (k: string) => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: k });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
    };
    await key("ArrowDown");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Sửa" }));
    await key("ArrowDown");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Xóa" }));
    await key("ArrowDown");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Sửa" }));
    await key("ArrowUp");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Xóa" }));
    await key("Escape");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("bấm ra ngoài thì đóng", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Thao tác đơn DH001" }));
    // Radix gắn bộ nghe "bấm ra ngoài" sau một nhịp; trình duyệt phát pointerdown trước mousedown.
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.pointerDown(document.body);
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
