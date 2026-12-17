// @vitest-environment jsdom
// Lịch chọn ngày (12/12) = Calendar + Popover của shadcn/ui (Task 704).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateInput } from "./DateInput";

afterEach(cleanup);

const openCal = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Mở lịch chọn ngày" }));
  return screen.findByRole("dialog", { name: "Chọn ngày" });
};

describe("Calendar (lịch chọn ngày, 12/12)", () => {
  it("tuần bắt đầu thứ Hai, tiêu đề tháng tiếng Việt", async () => {
    render(<DateInput aria-label="Ngày" value="2026-12-11" onChange={vi.fn()} />);
    const cal = await openCal();
    expect(cal.textContent).toContain("Tháng 12, 2026");
    const heads = Array.from(cal.querySelectorAll("th")).map((h) => h.textContent);
    expect(heads[0]).toBe("T2");
    expect(heads[6]).toBe("CN");
  });
  it("bấm nút lịch mở lịch, chọn ngày điền ô dd/mm/yyyy và đóng; ngày quá max bị khóa; Esc đóng", async () => {
    const onChange = vi.fn();
    render(<DateInput aria-label="Ngày" value="2026-12-11" max="2026-12-20" onChange={onChange} />);
    await openCal();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "21/12/2026" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "15/12/2026" }));
    expect(onChange).toHaveBeenCalledWith("2026-12-15");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Chọn ngày" })).toBeNull();
    });
    const cal = await openCal();
    fireEvent.keyDown(cal, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Chọn ngày" })).toBeNull();
    });
  });
  it("Xóa làm trống ô", async () => {
    const onChange = vi.fn();
    render(<DateInput aria-label="Ngày" value="2026-12-11" onChange={onChange} />);
    await openCal();
    fireEvent.click(screen.getByRole("button", { name: "Xóa" }));
    expect(onChange).toHaveBeenCalledWith("");
  });
});
