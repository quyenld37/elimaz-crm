// @vitest-environment jsdom
// Ô chọn có tìm, thêm mới và chọn nhiều (Task 567; mockup mục 2 "Nhà cung cấp (có tìm)", "Nhãn").
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Combobox, MultiSelect } from "./Combobox";

afterEach(cleanup);

const SUP = [
  { value: "s12", label: "Xưởng may Hoàng Gia", meta: "NCC012" },
  { value: "s4", label: "Xưởng lụa Vạn Phúc", meta: "NCC004" },
  { value: "s9", label: "Cửa hàng Đức Minh", meta: "NCC009" },
];

function Box(props: { onCreate?: (t: string) => void; required?: boolean }) {
  const [v, setV] = useState<string | null>(null);
  return (
    <Combobox
      label="Nhà cung cấp"
      options={SUP}
      value={v}
      onChange={setV}
      onCreate={props.onCreate}
      createLabel={(t) => `Thêm "${t}" làm nhà cung cấp mới`}
      required={props.required}
    />
  );
}

describe("Combobox", () => {
  it("mở danh sách khi bấm; liệt kê đủ, có mã phụ", () => {
    render(<Box />);
    const input = screen.getByRole("combobox", { name: /Nhà cung cấp/u });
    expect(input.getAttribute("aria-expanded")).toBe("false");
    fireEvent.focus(input);
    fireEvent.mouseDown(input);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("option")).toHaveLength(3);
    expect(screen.getByText("NCC012")).toBeTruthy();
  });

  it("tìm không cần gõ dấu, không phân biệt hoa thường", () => {
    render(<Box />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "xuong" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Xưởng may Hoàng GiaNCC012",
      "Xưởng lụa Vạn PhúcNCC004",
    ]);
    fireEvent.change(input, { target: { value: "DUC" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  it("chọn bằng chuột: ô hiện tên đã chọn, danh sách đóng", () => {
    const { container } = render(<Box />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    fireEvent.change(input, { target: { value: "van" } });
    fireEvent.mouseDown(screen.getByRole("option", { name: /Vạn Phúc/u }));
    expect(input.value).toBe("Xưởng lụa Vạn Phúc");
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("[role=listbox]")).toBeNull();
  });

  it("bàn phím: mũi tên xuống/lên đi qua mục, Enter chọn, Esc đóng và trả chữ cũ", () => {
    render(<Box />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[1]?.id);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("Xưởng lụa Vạn Phúc");
    fireEvent.change(input, { target: { value: "zzz" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("Xưởng lụa Vạn Phúc");
    expect(input.getAttribute("aria-expanded")).toBe("false");
  });

  it("không thấy thì cho thêm mới ngay; chọn dòng đó gọi onCreate với chữ đã gõ", () => {
    const onCreate = vi.fn();
    render(<Box onCreate={onCreate} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "Xưởng Lan" } });
    const add = screen.getByRole("option", { name: 'Thêm "Xưởng Lan" làm nhà cung cấp mới' });
    fireEvent.mouseDown(add);
    expect(onCreate).toHaveBeenCalledWith("Xưởng Lan");
  });

  it("không có onCreate thì không hiện dòng thêm mới, báo 'Không có kết quả'", () => {
    render(<Box />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "qqq" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText("Không có kết quả.")).toBeTruthy();
  });

  it("mục bị khóa (disabled): Enter bằng bàn phím cũng không chọn được", () => {
    const onChange = vi.fn();
    render(
      <Combobox
        label="Kho"
        options={[
          { value: "a", label: "Kho A" },
          { value: "b", label: "Kho B", disabled: true },
        ]}
        value={null}
        onChange={onChange}
      />,
    );
    const input = screen.getByRole("combobox");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole("option", { name: "Kho B" }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("chữ trùng đúng một mục có sẵn thì không mời thêm mới", () => {
    render(<Box onCreate={vi.fn()} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "xưởng lụa vạn phúc" } });
    expect(screen.queryByRole("option", { name: /Thêm/u })).toBeNull();
  });

  it("bắt buộc: rời ô khi chưa chọn báo lỗi; rời ô mà chữ gõ dở bị bỏ, ô trở về mục đã chọn", () => {
    render(<Box required />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    fireEvent.change(input, { target: { value: "xu" } });
    fireEvent.blur(input);
    expect(screen.getByText("Chưa chọn nhà cung cấp.")).toBeTruthy();
    expect(input.value).toBe("");
  });
});

function Tags(props: { onCreate?: (t: string) => void }) {
  const [v, setV] = useState<string[]>(["quen"]);
  return (
    <MultiSelect
      label="Nhãn"
      options={[
        { value: "quen", label: "Khách quen" },
        { value: "si", label: "Khách sỉ" },
        { value: "vip", label: "VIP" },
      ]}
      value={v}
      onChange={setV}
      onCreate={props.onCreate}
      placeholder="Thêm nhãn…"
    />
  );
}

describe("MultiSelect", () => {
  it("hiện các mục đã chọn thành thẻ có ×; bấm × bỏ mục đó", () => {
    render(<Tags />);
    expect(screen.getByText("Khách quen")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ Khách quen" }));
    expect(screen.queryByText("Khách quen")).toBeNull();
  });

  it("danh sách chỉ liệt kê mục chưa chọn; chọn thêm thì thành thẻ", () => {
    render(<Tags />);
    const input = screen.getByRole("combobox", { name: "Nhãn" });
    fireEvent.focus(input);
    fireEvent.mouseDown(input);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Khách sỉ", "VIP"]);
    fireEvent.mouseDown(screen.getByRole("option", { name: "VIP" }));
    expect(screen.getByRole("button", { name: "Bỏ VIP" })).toBeTruthy();
  });

  it("mục khóa không thêm được bằng Enter", () => {
    const onChange = vi.fn();
    render(
      <MultiSelect
        label="Nhãn"
        options={[{ value: "x", label: "Khóa", disabled: true }]}
        value={[]}
        onChange={onChange}
      />,
    );
    const input = screen.getByRole("combobox", { name: "Nhãn" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Backspace khi ô trống bỏ thẻ cuối; có onCreate thì Enter thêm nhãn mới gõ", () => {
    const onCreate = vi.fn();
    render(<Tags onCreate={onCreate} />);
    const input = screen.getByRole("combobox", { name: "Nhãn" });
    fireEvent.change(input, { target: { value: "Hay đổi size" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCreate).toHaveBeenCalledWith("Hay đổi size");
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(screen.queryByRole("button", { name: "Bỏ Khách quen" })).toBeNull();
  });
});
