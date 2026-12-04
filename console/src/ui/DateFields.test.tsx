// @vitest-environment jsdom
// Ô ngày và khoảng ngày giờ Việt Nam (Task 567; mockup mục 2 "Ngày, khoảng ngày").
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dmyToIso, isoToDmy } from "./DateInput";
import { DateField, DateRange, DateTimeField, type DateRangeValue } from "./DateFields";

afterEach(cleanup);

describe("DateField", () => {
  it("gõ dd/mm/yyyy ra giá trị YYYY-MM-DD; hiện dd/mm/yyyy dù ngôn ngữ trình duyệt là en-US", () => {
    const onChange = vi.fn();
    function Host() {
      const [v, setV] = useState("");
      return (
        <DateField
          label="Ngày sinh"
          value={v}
          onChange={(x) => {
            onChange(x);
            setV(x);
          }}
        />
      );
    }
    render(<Host />);
    const input = screen.getByLabelText<HTMLInputElement>("Ngày sinh");
    expect(input.type).toBe("text");
    expect(input.inputMode).toBe("numeric");
    fireEvent.change(input, { target: { value: "08031995" } });
    expect(input.value).toBe("08/03/1995");
    expect(onChange).toHaveBeenLastCalledWith("1995-03-08");
    expect(navigator.language).toMatch(/^en/u);
  });

  it("giá trị sai báo lỗi khi rời ô và không ra ngày", () => {
    const onChange = vi.fn();
    render(<DateField label="Ngày sinh" value="" onChange={onChange} />);
    const input = screen.getByLabelText("Ngày sinh");
    fireEvent.change(input, { target: { value: "31022026" } });
    expect(onChange).toHaveBeenLastCalledWith("");
    fireEvent.blur(input);
    expect(screen.getByText("Nhập ngày đúng dạng dd/mm/yyyy, ví dụ 29/11/2026.")).toBeTruthy();
  });

  it("dmyToIso: ngày có thật, 29/02 năm nhuận, từ chối ngày không có thật", () => {
    expect(dmyToIso("29/02/2028")).toBe("2028-02-29");
    expect(dmyToIso("29/02/2027")).toBeNull();
    expect(dmyToIso("1/3/2026")).toBe("2026-03-01");
    expect(dmyToIso("")).toBe("");
    expect(dmyToIso("12/2026")).toBeNull();
    expect(isoToDmy("2026-11-29")).toBe("29/11/2026");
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
  it("gõ dd/mm/yyyy và HH:mm (24 giờ) ra YYYY-MM-DDTHH:mm; thiếu giờ thì chưa ra giá trị; giờ sai báo lỗi", () => {
    const onChange = vi.fn();
    function Host() {
      const [v, setV] = useState("");
      return (
        <DateTimeField
          label="Gọi lại lúc"
          value={v}
          onChange={(x) => {
            onChange(x);
            setV(x);
          }}
        />
      );
    }
    render(<Host />);
    const date = screen.getByLabelText<HTMLInputElement>("Gọi lại lúc");
    const time = screen.getByLabelText<HTMLInputElement>("HH:mm của Gọi lại lúc");
    expect(date.type).toBe("text");
    fireEvent.change(date, { target: { value: "23112026" } });
    expect(date.value).toBe("23/11/2026");
    expect(onChange).not.toHaveBeenCalledWith(expect.stringContaining("T"));
    fireEvent.change(time, { target: { value: "1500" } });
    expect(time.value).toBe("15:00");
    expect(onChange).toHaveBeenLastCalledWith("2026-11-23T15:00");
    fireEvent.change(time, { target: { value: "2575" } });
    expect(onChange).toHaveBeenLastCalledWith("");
    fireEvent.blur(time);
    expect(screen.getByText(/Nhập đúng dạng dd\/mm\/yyyy và giờ HH:mm/u)).toBeTruthy();
  });

  it("min: giờ sớm hơn báo lỗi nói rõ giới hạn; bắt buộc mà trống báo chưa nhập", () => {
    render(<DateTimeField label="Gọi lại lúc" value="2026-11-01T08:00" min="2026-11-29T09:30" onChange={vi.fn()} />);
    fireEvent.blur(screen.getByLabelText("Gọi lại lúc"));
    expect(screen.getByText("Chọn giờ không sớm hơn 09:30 29/11/2026.")).toBeTruthy();
    cleanup();
    render(<DateTimeField label="Gọi lại lúc" required value="" onChange={vi.fn()} />);
    const [first] = screen.getAllByLabelText(/Gọi lại lúc/u);
    if (first) fireEvent.blur(first);
    expect(screen.getByText("Chưa nhập gọi lại lúc.")).toBeTruthy();
  });
});

const NOW = new Date("2026-11-29T05:00:00Z");

function Range(props: { initial?: DateRangeValue; onIso?: (r: { from?: string; to?: string }) => void }) {
  const [v, setV] = useState<DateRangeValue>(props.initial ?? { from: "", to: "" });
  return <DateRange label="Thời gian chạy" value={v} onChange={setV} now={() => NOW} onIsoChange={props.onIso} />;
}

describe("DateRange", () => {
  it("hai ô ngày giờ dd/mm/yyyy HH:mm, ghi rõ giờ Việt Nam", () => {
    render(<Range />);
    expect(screen.getByLabelText<HTMLInputElement>("Từ").type).toBe("text");
    expect(screen.getByLabelText<HTMLInputElement>("Đến").type).toBe("text");
    expect(screen.getByText(/Giờ Việt Nam \(UTC\+7\)/u)).toBeTruthy();
  });

  it("nút Hôm nay, 7 ngày, Tháng này điền theo giờ VN", () => {
    render(<Range />);
    fireEvent.click(screen.getByRole("button", { name: "Hôm nay" }));
    expect(screen.getByLabelText<HTMLInputElement>("Từ").value).toBe("29/11/2026");
    expect(screen.getByLabelText<HTMLInputElement>("HH:mm của Từ").value).toBe("00:00");
    expect(screen.getByLabelText<HTMLInputElement>("HH:mm của Đến").value).toBe("23:59");
    fireEvent.click(screen.getByRole("button", { name: "7 ngày" }));
    expect(screen.getByLabelText<HTMLInputElement>("Từ").value).toBe("23/11/2026");
    fireEvent.click(screen.getByRole("button", { name: "Tháng này" }));
    expect(screen.getByLabelText<HTMLInputElement>("Đến").value).toBe("30/11/2026");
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
    fireEvent.change(screen.getByLabelText("Đến"), { target: { value: "05/12/2026" } });
    expect(screen.queryByText(/phải sau/u)).toBeNull();
  });

  it("chưa chọn gì thì hai ô giữ trống (không tự điền)", () => {
    render(<Range />);
    expect(screen.getByLabelText<HTMLInputElement>("Từ").value).toBe("");
  });
});
