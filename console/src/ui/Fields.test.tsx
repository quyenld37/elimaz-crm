// @vitest-environment jsdom
// Ô chữ, tiền, SĐT, tìm, chọn (Task 567; mockup bộ component mục 2). HV26: kiểm lỗi khi rời ô, không lúc đang gõ.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MoneyField, PhoneField, SearchField, Select, TextField } from "./Fields";
import { pickOption } from "./selectTestkit";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Text(props: { initial?: string; required?: boolean; error?: string; max?: number; multiline?: boolean }) {
  const [v, setV] = useState(props.initial ?? "");
  return (
    <TextField
      label="Tên mẫu"
      value={v}
      onChange={setV}
      required={props.required}
      error={props.error}
      maxLength={props.max}
      multiline={props.multiline}
      hint="Hiện trên web và hóa đơn."
      validate={(x) => (x.includes("#") ? "Không dùng dấu #." : undefined)}
    />
  );
}

describe("TextField", () => {
  it("nhãn ở trên gắn với ô, dấu * khi bắt buộc, gợi ý dưới ô", () => {
    render(<Text required />);
    const input = screen.getByLabelText(/Tên mẫu/u);
    expect(input.tagName).toBe("INPUT");
    expect(screen.getByText("*")).toBeTruthy();
    expect(screen.getByText("Hiện trên web và hóa đơn.")).toBeTruthy();
    expect(input.getAttribute("aria-describedby")).toBeTruthy();
  });

  it("HV26: đang gõ chưa báo lỗi; rời ô mới báo; sửa đúng thì lỗi biến mất ngay", () => {
    render(<Text />);
    const input = screen.getByLabelText(/Tên mẫu/u);
    fireEvent.change(input, { target: { value: "Áo #1" } });
    expect(screen.queryByText("Không dùng dấu #.")).toBeNull();
    fireEvent.blur(input);
    expect(screen.getByText("Không dùng dấu #.")).toBeTruthy();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(input, { target: { value: "Áo 1" } });
    expect(screen.queryByText("Không dùng dấu #.")).toBeNull();
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });

  it("bắt buộc mà để trống: rời ô báo 'Chưa nhập tên mẫu'; có chữ thì không", () => {
    render(<Text required />);
    const input = screen.getByLabelText(/Tên mẫu/u);
    fireEvent.focus(input);
    expect(screen.queryByText(/Chưa nhập/u)).toBeNull();
    fireEvent.blur(input);
    expect(screen.getByText("Chưa nhập tên mẫu.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "Đầm" } });
    expect(screen.queryByText(/Chưa nhập/u)).toBeNull();
  });

  it("lỗi từ máy chủ (error) hiện ngay không cần rời ô và đè lỗi tại chỗ", () => {
    render(<Text initial="DAM0123" error="Mã DAM0123 đã có. Đổi mã khác." />);
    expect(screen.getByText("Mã DAM0123 đã có. Đổi mã khác.")).toBeTruthy();
  });

  it("nhiều dòng có đếm ký tự 'n / tối đa' và chặn quá tối đa", () => {
    render(<Text multiline max={10} initial="abc" />);
    const area = screen.getByLabelText(/Tên mẫu/u);
    expect(area.tagName).toBe("TEXTAREA");
    expect(screen.getByText("3 / 10")).toBeTruthy();
    expect(area.getAttribute("maxlength")).toBe("10");
  });

  it("ô nhiều dòng: mặc định 3 dòng, rows đổi chiều cao", () => {
    render(<TextField label="Mô tả" multiline rows={8} value="" onChange={() => undefined} />);
    expect(screen.getByLabelText("Mô tả").getAttribute("rows")).toBe("8");
  });

  it("khóa và chỉ đọc", () => {
    const { rerender } = render(<TextField label="Kho" value="Kho chính" onChange={vi.fn()} disabled />);
    expect(screen.getByLabelText<HTMLInputElement>("Kho").disabled).toBe(true);
    rerender(<TextField label="Kho" value="KH000231" onChange={vi.fn()} readOnly />);
    expect(screen.getByLabelText<HTMLInputElement>("Kho").readOnly).toBe(true);
  });
});

function Money(props: { initial?: number | null; max?: number; unit?: string }) {
  const [v, setV] = useState<number | null>(props.initial ?? null);
  return <MoneyField label="Giá bán" value={v} onChange={setV} max={props.max} unit={props.unit} required />;
}

describe("MoneyField", () => {
  it("tự thêm dấu chấm khi gõ; có đơn vị đ", () => {
    render(<Money />);
    const input = screen.getByLabelText(/Giá bán/u);
    fireEvent.change(input, { target: { value: "350000" } });
    expect((input as HTMLInputElement).value).toBe("350.000");
    expect(screen.getByText("đ")).toBeTruthy();
    expect(input.getAttribute("inputmode")).toBe("numeric");
  });

  it("không nhận chữ, dấu trừ; số âm không vào được", () => {
    render(<Money initial={350000} />);
    const input = screen.getByLabelText<HTMLInputElement>(/Giá bán/u);
    fireEvent.change(input, { target: { value: "-350.000x" } });
    expect(input.value).toBe("350.000");
    fireEvent.change(input, { target: { value: "" } });
    expect(input.value).toBe("");
  });

  it("dán số thập phân hoặc kiểu lạ thì bị chặn (không nhân giá lên âm thầm); dán 1.800.000 hoặc số liền thì nhận", () => {
    render(<Money initial={350000} />);
    const input = screen.getByLabelText<HTMLInputElement>(/Giá bán/u);
    const paste = (text: string) => fireEvent.paste(input, { clipboardData: { getData: () => text } });
    expect(paste("1.800.000,50")).toBe(false);
    expect(paste("1800000.50")).toBe(false);
    expect(paste("1,5")).toBe(false);
    expect(paste("1.800.000")).toBe(true);
    expect(paste("1800000")).toBe(true);
  });

  it("gõ phẩy bị bỏ; bôi đen thay nhiều ký tự và gõ thêm một số vẫn nhận", () => {
    render(<Money initial={1800000} />);
    const input = screen.getByLabelText<HTMLInputElement>(/Giá bán/u);
    fireEvent.change(input, { target: { value: "1,800.000" } });
    expect(input.value).toBe("1.800.000");
    fireEvent.change(input, { target: { value: "1.5.000" } });
    expect(input.value).toBe("15.000");
    fireEvent.change(input, { target: { value: "15.0001" } });
    expect(input.value).toBe("150.001");
  });

  it("kéo thả hay trình duyệt tự điền chữ lạ vào ô tiền thì bị chặn (Task 569)", () => {
    render(<Money initial={350000} />);
    const input = screen.getByLabelText<HTMLInputElement>(/Giá bán/u);
    const drop = (text: string) => fireEvent.drop(input, { dataTransfer: { getData: () => text } });
    expect(drop("1800000.50")).toBe(false);
    expect(drop("abc")).toBe(false);
    expect(drop("1.800.000")).toBe(true);
    // Tự điền (insertReplacementText) kiểu lạ: giữ giá trị cũ; kiểu đúng: nhận.
    fireEvent.input(input, { target: { value: "1800000.50" }, inputType: "insertReplacementText" });
    expect(input.value).toBe("350.000");
    fireEvent.input(input, { target: { value: "1800000" }, inputType: "insertReplacementText" });
    expect(input.value).toBe("1.800.000");
  });

  it("Backspace ngay sau dấu chấm nhóm nhảy qua dấu chấm thay vì kẹt con trỏ; Delete trước dấu chấm cũng vậy", () => {
    render(<Money initial={1800000} />);
    const input = screen.getByLabelText<HTMLInputElement>(/Giá bán/u);
    input.setSelectionRange(2, 2); // "1.|800.000"
    expect(fireEvent.keyDown(input, { key: "Backspace" })).toBe(false);
    expect(input.selectionStart).toBe(1);
    input.setSelectionRange(1, 1); // "1|.800.000"
    expect(fireEvent.keyDown(input, { key: "Delete" })).toBe(false);
    expect(input.selectionStart).toBe(2);
    input.setSelectionRange(3, 3); // "1.8|00.000": Backspace thường không bị chặn
    expect(fireEvent.keyDown(input, { key: "Backspace" })).toBe(true);
    input.setSelectionRange(1, 3); // đang bôi đen: không can thiệp
    expect(fireEvent.keyDown(input, { key: "Backspace" })).toBe(true);
  });

  it("quá 15 chữ số thì bỏ lần gõ đó", () => {
    render(<Money initial={999999999999999} />);
    const input = screen.getByLabelText<HTMLInputElement>(/Giá bán/u);
    fireEvent.change(input, { target: { value: "9.999.999.999.999.999" } });
    expect(input.value).toBe("999.999.999.999.999");
  });

  it("vượt tối đa: rời ô báo lỗi nói rõ mức; trống + bắt buộc báo chưa nhập", () => {
    render(<Money initial={150} max={100} unit="%" />);
    const input = screen.getByLabelText(/Giá bán/u);
    fireEvent.blur(input);
    expect(screen.getByText("Tối đa 100 %.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getByText("Chưa nhập giá bán.")).toBeTruthy();
  });
});

function Phone(props: { onValue?: (v: string) => void }) {
  const [v, setV] = useState("");
  return (
    <PhoneField
      label="Số điện thoại"
      value={v}
      onChange={(x) => {
        setV(x);
        props.onValue?.(x);
      }}
    />
  );
}

describe("PhoneField", () => {
  it("giá trị lưu là số liền (bỏ dấu cách, chấm, +84), ô hiện nhóm 4-3-3", () => {
    const seen = vi.fn();
    render(<Phone onValue={seen} />);
    const input = screen.getByLabelText<HTMLInputElement>("Số điện thoại");
    fireEvent.change(input, { target: { value: "+84 912.345.678" } });
    expect(seen).toHaveBeenLastCalledWith("0912345678");
    expect(input.value).toBe("0912 345 678");
    expect(input.getAttribute("inputmode")).toBe("tel");
  });

  it("rời ô: thiếu số báo lỗi có cách sửa; đủ 10 số thì không", () => {
    render(<Phone />);
    const input = screen.getByLabelText("Số điện thoại");
    fireEvent.change(input, { target: { value: "091234" } });
    expect(screen.queryByText(/10 số/u)).toBeNull();
    fireEvent.blur(input);
    expect(screen.getByText("Số điện thoại gồm 10 số, ví dụ 0912 345 678.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "0912345678" } });
    expect(screen.queryByText(/10 số/u)).toBeNull();
  });
});

describe("SearchField", () => {
  it("chỉ tìm sau khi ngừng gõ 0,3 giây; gõ tiếp thì đếm lại, chỉ gọi một lần với chữ cuối", () => {
    const onSearch = vi.fn();
    render(<SearchField label="Tìm đơn" onSearch={onSearch} />);
    const input = screen.getByRole("searchbox", { name: "Tìm đơn" });
    fireEvent.change(input, { target: { value: "56" } });
    act(() => void vi.advanceTimersByTime(200));
    fireEvent.change(input, { target: { value: "5678" } });
    act(() => void vi.advanceTimersByTime(299));
    expect(onSearch).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith("5678");
  });

  it("không tìm lúc mới hiện; ✕ chỉ hiện khi có chữ, bấm là xóa và tìm ngay (không chờ)", () => {
    const onSearch = vi.fn();
    render(<SearchField label="Tìm đơn" onSearch={onSearch} defaultValue="abc" />);
    act(() => void vi.advanceTimersByTime(1000));
    expect(onSearch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Xóa chữ tìm" }));
    expect(onSearch).toHaveBeenCalledWith("");
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("");
    expect(screen.queryByRole("button", { name: "Xóa chữ tìm" })).toBeNull();
    act(() => void vi.advanceTimersByTime(1000));
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it("Enter tìm ngay và hủy lượt chờ", () => {
    const onSearch = vi.fn();
    render(<SearchField label="Tìm đơn" onSearch={onSearch} />);
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "áo" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSearch).toHaveBeenCalledWith("áo");
    act(() => void vi.advanceTimersByTime(1000));
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it("gỡ khỏi trang giữa lúc chờ thì không gọi tìm nữa", () => {
    const onSearch = vi.fn();
    const { unmount } = render(<SearchField label="Tìm đơn" onSearch={onSearch} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "x" } });
    unmount();
    act(() => void vi.advanceTimersByTime(1000));
    expect(onSearch).not.toHaveBeenCalled();
  });
});

const CATS = [
  { value: "ao", label: "Áo sơ mi" },
  { value: "dam", label: "Đầm" },
  { value: "quan", label: "Quần", disabled: true },
];

describe("Select", () => {
  it("ô chọn có nhãn, chữ chọn trước, mũi tên nằm trong ô; chọn gọi onChange", () => {
    const onChange = vi.fn();
    const { container } = render(
      <Select label="Danh mục" required placeholder="Chọn danh mục" options={CATS} value="" onChange={onChange} />,
    );
    const sel = screen.getByRole("combobox", { name: /Danh mục/u });
    expect(sel.textContent).toContain("Chọn danh mục");
    expect(container.querySelector(".ui-inp svg")).not.toBeNull();
    pickOption(sel, "Đầm");
    expect(onChange).toHaveBeenCalledWith("dam");
  });

  it("ca 1 (Task 704): không còn <select> của hệ điều hành; danh sách là listbox của CRM, mục khóa không chọn được", () => {
    const onChange = vi.fn();
    const { container } = render(
      <Select label="Nền tảng" options={CATS} value="ao" onChange={onChange} placeholder="Tất cả" />,
    );
    expect(container.querySelector("select:not([aria-hidden])")).toBeNull();
    const sel = screen.getByRole("combobox", { name: "Nền tảng" });
    fireEvent.keyDown(sel, { key: "Enter" });
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Quần" }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("option", { name: "Áo sơ mi" }).getAttribute("data-state")).toBe("checked");
    fireEvent.click(screen.getByRole("option", { name: "Quần" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("chọn lại mục 'chưa chọn' trả chuỗi rỗng", () => {
    const onChange = vi.fn();
    render(<Select label="Danh mục" placeholder="Chọn danh mục" options={CATS} value="ao" onChange={onChange} />);
    pickOption(screen.getByRole("combobox", { name: "Danh mục" }), "Chọn danh mục");
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("bắt buộc mà chưa chọn: rời ô báo 'Chưa chọn danh mục.'", () => {
    render(<Select label="Danh mục" required placeholder="Chọn danh mục" options={CATS} value="" onChange={vi.fn()} />);
    fireEvent.blur(screen.getByRole("combobox", { name: /Danh mục/u }));
    expect(screen.getByText("Chưa chọn danh mục.")).toBeTruthy();
  });

  it("trên 7 lựa chọn thì thành ô có tìm (combobox)", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ value: `v${String(i)}`, label: `Mục ${String(i)}` }));
    render(<Select label="Kho" options={many} value="" onChange={vi.fn()} />);
    expect(screen.getByRole("combobox", { name: "Kho" }).tagName).toBe("INPUT");
  });
});

describe("hideLabel (ux-0312, ô trên thanh lọc)", () => {
  it("nhãn ẩn khỏi màn nhưng ô vẫn có tên đọc được", () => {
    render(
      <Select
        label="Kỳ"
        hideLabel
        value="7"
        onChange={() => undefined}
        options={[
          { value: "7", label: "7 ngày qua" },
          { value: "30", label: "30 ngày qua" },
        ]}
      />,
    );
    expect(screen.getByRole("combobox", { name: "Kỳ" })).toBeTruthy();
    expect(screen.getByText("Kỳ").className).toContain("sr-only");
  });
});

describe("Select: mục có giá trị rỗng (Task 704)", () => {
  it('mục "" là lựa chọn thật (vd "Mọi Page"): hiện trên ô khi giá trị rỗng, chọn được, không thêm dòng gợi ý', async () => {
    const { changeValue, optionNames } = await import("./selectTestkit");
    const onChange = vi.fn();
    const { rerender } = render(
      <Select
        label="Áp cho Page"
        value="p1"
        onChange={onChange}
        options={[
          { value: "", label: "Mọi Page" },
          { value: "p1", label: "Page 1" },
        ]}
      />,
    );
    const el = screen.getByRole("combobox", { name: "Áp cho Page" });
    expect(optionNames(el)).toEqual(["Mọi Page", "Page 1"]);
    changeValue(el, "");
    expect(onChange).toHaveBeenCalledWith("");
    rerender(
      <Select
        label="Áp cho Page"
        value=""
        onChange={onChange}
        options={[
          { value: "", label: "Mọi Page" },
          { value: "p1", label: "Page 1" },
        ]}
      />,
    );
    expect(el.textContent).toContain("Mọi Page");
  });
});
