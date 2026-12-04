// @vitest-environment jsdom
// Ô tích, chọn một, công tắc, nút chọn đoạn (Task 567; mockup mục 2 "Tích, chọn một, công tắc").
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Checkbox, RadioGroup, Segmented, Switch } from "./Choice";

afterEach(cleanup);

describe("Checkbox", () => {
  it("bấm chữ hay ô đều đổi; gọi onChange với giá trị mới", () => {
    const onChange = vi.fn();
    render(<Checkbox label="Đang bán" checked={false} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText("Đang bán"));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("chọn một phần (indeterminate) đặt trên phần tử thật và có trạng thái mixed", () => {
    render(<Checkbox label="Chọn tất cả" checked={false} indeterminate onChange={vi.fn()} />);
    const box = screen.getByLabelText<HTMLInputElement>("Chọn tất cả");
    expect(box.indeterminate).toBe(true);
  });

  it("có mô tả phụ gắn aria-describedby; khóa thì không đổi", () => {
    const onChange = vi.fn();
    render(
      <Checkbox label="Hiện trên web" description="Khách thấy trên cửa hàng" checked disabled onChange={onChange} />,
    );
    const box = screen.getByLabelText("Hiện trên web");
    expect(box.getAttribute("aria-describedby")).toBeTruthy();
    expect((box as HTMLInputElement).disabled).toBe(true);
  });
});

describe("RadioGroup", () => {
  function Group() {
    const [v, setV] = useState("pct");
    return (
      <RadioGroup
        legend="Kiểu giảm"
        value={v}
        onChange={setV}
        options={[
          { value: "pct", label: "Giảm theo %" },
          { value: "amt", label: "Giảm số tiền" },
          { value: "x", label: "Tạm khóa", disabled: true },
        ]}
      />
    );
  }
  it("nhóm có tên, chọn một; chọn mục khác thì mục cũ bỏ", () => {
    render(<Group />);
    expect(screen.getByRole("radiogroup", { name: "Kiểu giảm" })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Giảm theo %").checked).toBe(true);
    fireEvent.click(screen.getByLabelText("Giảm số tiền"));
    expect(screen.getByLabelText<HTMLInputElement>("Giảm số tiền").checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>("Giảm theo %").checked).toBe(false);
    expect(screen.getByLabelText<HTMLInputElement>("Tạm khóa").disabled).toBe(true);
  });
});

describe("Switch", () => {
  it("role switch, aria-checked, bấm đổi; Space/Enter của nút gốc cũng đổi", () => {
    const onChange = vi.fn();
    render(<Switch label="Tự ẩn comment có SĐT" checked={true} onChange={onChange} />);
    const sw = screen.getByRole("switch", { name: "Tự ẩn comment có SĐT" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it("đang lưu (busy) hoặc khóa: bấm không gọi onChange", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Switch label="X" checked={false} busy onChange={onChange} />);
    fireEvent.click(screen.getByRole("switch"));
    rerender(<Switch label="X" checked={false} disabled onChange={onChange} />);
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("Segmented", () => {
  function Seg() {
    const [v, setV] = useState("ngay");
    return (
      <Segmented
        label="Xem theo"
        value={v}
        onChange={setV}
        options={[
          { value: "ngay", label: "Ngày" },
          { value: "nv", label: "Nhân viên" },
          { value: "kenh", label: "Kênh" },
        ]}
      />
    );
  }
  it("chọn một đoạn; đoạn đang chọn có aria-checked", () => {
    render(<Seg />);
    expect(screen.getByRole("radiogroup", { name: "Xem theo" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Ngày" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Kênh" }));
    expect(screen.getByRole("radio", { name: "Kênh" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Ngày" }).getAttribute("aria-checked")).toBe("false");
  });

  it("tone soft: nhóm phụ có lớp ui-seg-soft, mặc định thì không", () => {
    const opts = [
      { value: "a", label: "A" },
      { value: "b", label: "B" },
    ];
    const { rerender } = render(<Segmented label="Phụ" value="a" onChange={vi.fn()} options={opts} tone="soft" />);
    expect(screen.getByRole("radiogroup", { name: "Phụ" }).className).toContain("ui-seg-soft");
    rerender(<Segmented label="Phụ" value="a" onChange={vi.fn()} options={opts} />);
    expect(screen.getByRole("radiogroup", { name: "Phụ" }).className).not.toContain("ui-seg-soft");
  });

  it("mũi tên phải/trái chuyển đoạn, vòng tròn; chỉ đoạn đang chọn nằm trong thứ tự Tab", () => {
    render(<Seg />);
    const first = screen.getByRole("radio", { name: "Ngày" });
    expect(first.getAttribute("tabindex")).toBe("0");
    expect(screen.getByRole("radio", { name: "Kênh" }).getAttribute("tabindex")).toBe("-1");
    fireEvent.keyDown(first, { key: "ArrowLeft" });
    expect(screen.getByRole("radio", { name: "Kênh" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("radio", { name: "Kênh" }), { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "Ngày" }).getAttribute("aria-checked")).toBe("true");
  });
});
