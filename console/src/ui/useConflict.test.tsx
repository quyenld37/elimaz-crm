// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, NetworkError } from "../app/errors";
import { DialogHost, clearDialogs } from "./dialogHost";
import { isVersionConflict, useConflict, type ConflictOptions } from "./useConflict";

afterEach(() => {
  act(() => {
    clearDialogs();
  });
  cleanup();
});

const conflict = new ApiError({ status: 409, code: "version_conflict", details: {} });

function run(err: unknown, o: ConflictOptions): { result: Promise<boolean> } {
  let result!: Promise<boolean>;
  function Probe() {
    const { handle } = useConflict();
    return (
      <button
        onClick={() => {
          result = handle(err, o);
        }}
      >
        gửi
      </button>
    );
  }
  render(
    <>
      <Probe />
      <DialogHost />
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "gửi" }));
  return {
    get result() {
      return result;
    },
  };
}

describe("isVersionConflict", () => {
  it("chỉ 409 + version_conflict", () => {
    expect(isVersionConflict(conflict)).toBe(true);
    expect(isVersionConflict(new ApiError({ status: 409, code: "other", details: {} }))).toBe(false);
    expect(isVersionConflict(new ApiError({ status: 422, code: "version_conflict", details: {} }))).toBe(false);
    expect(isVersionConflict(new NetworkError())).toBe(false);
    expect(isVersionConflict(null)).toBe(false);
  });
});

describe("useConflict", () => {
  it("không phải xung đột: trả false, không mở hộp", async () => {
    const onReload = vi.fn();
    const r = run(new NetworkError(), { onReload });
    expect(await r.result).toBe(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onReload).not.toHaveBeenCalled();
  });
  it("xung đột: nêu người sửa, giờ, họ đổi gì; nút chính tải bản mới", async () => {
    const onReload = vi.fn();
    const r = run(conflict, {
      who: "Phạm Thu Trang",
      what: "đơn này",
      at: "14:32",
      summary: "đổi SĐT người nhận và thêm 1 món",
      onReload,
    });
    expect(await screen.findByRole("alertdialog", { name: "Phạm Thu Trang vừa sửa đơn này" })).toBeTruthy();
    expect(screen.getByText("Lúc 14:32: đổi SĐT người nhận và thêm 1 món. Phần bạn sửa chưa lưu.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tải bản mới rồi sửa lại" }));
    expect(await r.result).toBe(true);
    expect(onReload).toHaveBeenCalledTimes(1);
  });
  it("không biết ai: 'Có người vừa sửa mục này'; có onView thì có 'Xem bản mới'", async () => {
    const onReload = vi.fn();
    const onView = vi.fn();
    const r = run(conflict, { onReload, onView });
    await screen.findByRole("alertdialog", { name: "Có người vừa sửa mục này" });
    fireEvent.click(screen.getByRole("button", { name: "Xem bản mới" }));
    expect(await r.result).toBe(true);
    expect(onView).toHaveBeenCalledTimes(1);
    expect(onReload).not.toHaveBeenCalled();
  });
  it("không có onView: nút phụ là Đóng, không gọi gì; Esc cũng không tải lại", async () => {
    const onReload = vi.fn();
    const r = run(conflict, { onReload });
    fireEvent.click(await screen.findByRole("button", { name: "Đóng" }));
    expect(await r.result).toBe(true);
    expect(onReload).not.toHaveBeenCalled();
  });
});
