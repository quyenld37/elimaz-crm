// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, monthGrid } from "./Calendar";
import { DateInput } from "./DateInput";

afterEach(cleanup);

describe("Calendar (lịch chọn ngày, 12/12)", () => {
  it("lưới 6 tuần bắt đầu thứ Hai; cộng ngày qua tháng", () => {
    const g = monthGrid(2026, 11);
    expect(g).toHaveLength(42);
    expect(g[0]).toBe("2026-11-30");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("bấm nút lịch mở lịch, chọn ngày điền ô dd/mm/yyyy và đóng; ngày quá max bị khóa; Esc đóng", () => {
    const onChange = vi.fn();
    render(<DateInput aria-label="Ngày" value="2026-12-11" max="2026-12-20" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Mở lịch chọn ngày" }));
    expect(screen.getByRole("dialog", { name: "Chọn ngày" })).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "21/12/2026" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "15/12/2026" }));
    expect(onChange).toHaveBeenCalledWith("2026-12-15");
    expect(screen.queryByRole("dialog", { name: "Chọn ngày" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mở lịch chọn ngày" }));
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Chọn ngày" }), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Chọn ngày" })).toBeNull();
  });
  it("Xóa làm trống ô", () => {
    const onChange = vi.fn();
    render(<DateInput aria-label="Ngày" value="2026-12-11" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Mở lịch chọn ngày" }));
    fireEvent.click(screen.getByRole("button", { name: "Xóa" }));
    expect(onChange).toHaveBeenCalledWith("");
  });
});
