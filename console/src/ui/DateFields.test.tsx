// @vitest-environment jsdom
// Ô ngày và khoảng ngày giờ Việt Nam (Task 567; mockup mục 2 "Ngày, khoảng ngày").
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateField, DateRange, DateTimeField, type DateRangeValue } from "./DateFields";

afterEach(cleanup);

describe("DateField", () => {
  it("ô ngày gốc, giá trị dạng YYYY-MM-DD, đổi gọi onChange", () => {
    const onChange = vi.fn();
    render(<DateField label="Ngày sinh" value="" onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>("Ngày sinh");
    expect(input.type).toBe("date");
    fireEvent.change(input, { target: { value: "1995-03-08" } });
    expect(onChange).toHaveBeenCalledWith("1995-03-08");
  });

  it("min/max: rời ô với ngày ngoài khoảng báo lỗi nói rõ giới hạn", () => {
    render(<DateField label="Ngày sinh" value="2030-01-01" max="2026-11-29" onChange={vi.fn()} />);
    fireEvent.blur(screen.getByLabelText("Ngày sinh"));
    expect(screen.getByText("Chọn ngày không muộn hơn 29/11/2026.")).toBeTruthy();
  });

  it("bắt buộc mà trống: báo chưa nhập khi rời ô", () => {
    render(<DateField label="Ngày sinh" required value="" onChange={vi.fn()} />);
    fireEvent.blur(screen.getByLabelText(/Ngày sinh/u));
    expect(screen.getByText("Chưa nhập ngày sinh.")).toBeTruthy();
  });
});

describe("DateTimeField (Task 594)", () => {
  it("ô ngày giờ gốc, giá trị YYYY-MM-DDTHH:mm, đổi gọi onChange", () => {
    const onChange = vi.fn();
    render(<DateTimeField label="Gọi lại lúc" value="" onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>("Gọi lại lúc");
    expect(input.type).toBe("datetime-local");
    fireEvent.change(input, { target: { value: "2026-11-23T15:00" } });
    expect(onChange).toHaveBeenCalledWith("2026-11-23T15:00");
  });

  it("min: giờ sớm hơn báo lỗi nói rõ giới hạn; bắt buộc mà trống báo chưa nhập", () => {
    render(<DateTimeField label="Gọi lại lúc" value="2026-11-01T08:00" min="2026-11-29T09:30" onChange={vi.fn()} />);
    fireEvent.blur(screen.getByLabelText("Gọi lại lúc"));
    expect(screen.getByText("Chọn giờ không sớm hơn 09:30 29/11/2026.")).toBeTruthy();
    cleanup();
    render(<DateTimeField label="Gọi lại lúc" required value="" onChange={vi.fn()} />);
    fireEvent.blur(screen.getByLabelText(/Gọi lại lúc/u));
    expect(screen.getByText("Chưa nhập gọi lại lúc.")).toBeTruthy();
  });
});

const NOW = new Date("2026-11-29T05:00:00Z");

function Range(props: { initial?: DateRangeValue; onIso?: (r: { from?: string; to?: string }) => void }) {
  const [v, setV] = useState<DateRangeValue>(props.initial ?? { from: "", to: "" });
  return <DateRange label="Thời gian chạy" value={v} onChange={setV} now={() => NOW} onIsoChange={props.onIso} />;
}

describe("DateRange", () => {
  it("hai ô datetime-local, ghi rõ giờ Việt Nam", () => {
    render(<Range />);
    expect(screen.getByLabelText<HTMLInputElement>("Từ").type).toBe("datetime-local");
    expect(screen.getByLabelText<HTMLInputElement>("Đến").type).toBe("datetime-local");
    expect(screen.getByText(/Giờ Việt Nam \(UTC\+7\)/u)).toBeTruthy();
  });

  it("nút Hôm nay, 7 ngày, Tháng này điền theo giờ VN", () => {
    render(<Range />);
    fireEvent.click(screen.getByRole("button", { name: "Hôm nay" }));
    expect(screen.getByLabelText<HTMLInputElement>("Từ").value).toBe("2026-11-29T00:00");
    expect(screen.getByLabelText<HTMLInputElement>("Đến").value).toBe("2026-11-29T23:59");
    fireEvent.click(screen.getByRole("button", { name: "7 ngày" }));
    expect(screen.getByLabelText<HTMLInputElement>("Từ").value).toBe("2026-11-23T00:00");
    fireEvent.click(screen.getByRole("button", { name: "Tháng này" }));
    expect(screen.getByLabelText<HTMLInputElement>("Đến").value).toBe("2026-11-30T23:59");
  });

  it("báo ISO có +07:00 cho máy chủ khi đổi", () => {
    const onIso = vi.fn();
    render(<Range onIso={onIso} />);
    fireEvent.click(screen.getByRole("button", { name: "Tháng này" }));
    expect(onIso).toHaveBeenLastCalledWith({
      from: "2026-11-01T00:00:00+07:00",
      to: "2026-11-30T23:59:59.999+07:00",
    });
  });

  it("Đến sớm hơn Từ: rời ô báo lỗi nói cách sửa; hợp lệ thì không", () => {
    render(<Range initial={{ from: "2026-11-30T00:00", to: "2026-11-01T00:00" }} />);
    fireEvent.blur(screen.getByLabelText("Đến"));
    expect(screen.getByText("Thời điểm kết thúc phải sau thời điểm bắt đầu.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Đến"), { target: { value: "2026-12-05T10:00" } });
    expect(screen.queryByText(/phải sau/u)).toBeNull();
  });

  it("chưa chọn gì thì hai ô giữ trống (không tự điền)", () => {
    render(<Range />);
    expect(screen.getByLabelText<HTMLInputElement>("Từ").value).toBe("");
  });
});
