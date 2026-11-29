// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DialogHost, clearDialogs } from "./dialogHost";
import { FormDialog } from "./FormDialog";

afterEach(() => {
  act(() => {
    clearDialogs();
  });
  cleanup();
});

function setup(p: Partial<Parameters<typeof FormDialog>[0]> = {}) {
  const onClose = vi.fn();
  const onSubmit = vi.fn();
  render(
    <>
      <FormDialog open title="Thêm nhà cung cấp" submitLabel="Thêm" onClose={onClose} onSubmit={onSubmit} {...p}>
        <input aria-label="Tên" />
      </FormDialog>
      <DialogHost />
    </>,
  );
  return { onClose, onSubmit };
}

describe("FormDialog", () => {
  it("submitVariant danger: nút chính dạng nguy hiểm; mặc định là nút chính", () => {
    setup({ submitVariant: "danger" });
    expect(screen.getByRole("button", { name: "Thêm" }).className).toContain("ui-btn-danger");
    cleanup();
    setup();
    expect(screen.getByRole("button", { name: "Thêm" }).className).toContain("ui-btn-primary");
  });
  it("bấm nút chính và Enter trong ô đều gửi form", () => {
    const { onSubmit } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Thêm" }));
    fireEvent.submit(screen.getByRole("dialog").querySelector("form") ?? screen.getByLabelText("Tên"));
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });
  it("không đổi gì: Hủy và ✕ đóng ngay", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
  it("có chữ chưa lưu: Hủy hỏi lại; Ở lại giữ hộp, Bỏ thay đổi đóng", async () => {
    const { onClose } = setup({ dirty: true });
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    fireEvent.click(await screen.findByRole("button", { name: "Ở lại" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    fireEvent.click(await screen.findByRole("button", { name: "Bỏ thay đổi" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("có chữ chưa lưu: Esc không đóng", () => {
    const { onClose } = setup({ dirty: true });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });
  it("đang lưu: nút chính quay và khóa, Hủy khóa, không đóng được", () => {
    const { onClose } = setup({ busy: true });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Thêm/ }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Hủy" }).disabled).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });
  it("nút chính khóa nói lý do", () => {
    setup({ submitDisabledReason: "Nhập tên nhà cung cấp" });
    expect(screen.getByText("Nhập tên nhà cung cấp")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Thêm" }).disabled).toBe(true);
  });
});
