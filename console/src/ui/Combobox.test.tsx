// @vitest-environment jsdom
// Ô chọn có tìm, thêm mới và chọn nhiều (Task 567; mockup mục 2 "Nhà cung cấp (có tìm)", "Nhãn").
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

// Combobox của shadcn (Base UI, Task 704): danh sách mở khi bấm vào ô hoặc ↓, hiện sau một nhịp; chọn mục bằng click.
function typeIn(input: HTMLElement, text: string) {
  fireEvent.click(input);
  fireEvent.change(input, { target: { value: text } });
}
/** Mở danh sách bằng ↓ (focus vào ô trước) rồi đi xuống thêm `steps` mục. */
async function openByKey(input: HTMLElement, steps: number) {
  input.focus();
  fireEvent.keyDown(input, { key: "ArrowDown" });
  await screen.findAllByRole("option");
  for (let i = 0; i < steps; i++) fireEvent.keyDown(input, { key: "ArrowDown" });
}
const texts = () => screen.queryAllByRole("option").map((o) => o.textContent);

describe("Combobox", () => {
  it("mở danh sách khi bấm; liệt kê đủ, có mã phụ", async () => {
    render(<Box />);
    const input = screen.getByRole("combobox", { name: /Nhà cung cấp/u });
    expect(input.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(input);
    expect(await screen.findAllByRole("option")).toHaveLength(3);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("NCC012")).toBeTruthy();
  });

  it("tìm không cần gõ dấu, không phân biệt hoa thường", async () => {
    render(<Box />);
    const input = screen.getByRole("combobox");
    typeIn(input, "xuong");
    await waitFor(() => {
      expect(texts()).toEqual(["Xưởng may Hoàng GiaNCC012", "Xưởng lụa Vạn PhúcNCC004"]);
    });
    fireEvent.change(input, { target: { value: "DUC" } });
    await waitFor(() => {
      expect(texts()).toHaveLength(1);
    });
  });

  it("chọn bằng chuột: ô hiện tên đã chọn, danh sách đóng", async () => {
    render(<Box />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    typeIn(input, "van");
    fireEvent.click(await screen.findByRole("option", { name: /Vạn Phúc/u }));
    await waitFor(() => {
      expect(input.value).toBe("Xưởng lụa Vạn Phúc");
    });
    expect(input.getAttribute("aria-expanded")).toBe("false");
  });

  it("bàn phím: mũi tên xuống/lên đi qua mục, Enter chọn, Esc đóng và trả chữ cũ", async () => {
    render(<Box />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    await openByKey(input, 2);
    fireEvent.keyDown(input, { key: "ArrowUp" });
    await waitFor(() => {
      expect(input.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[1]?.id);
    });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(input.value).toBe("Xưởng lụa Vạn Phúc");
    });
    typeIn(input, "zzz");
    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() => {
      expect(input.getAttribute("aria-expanded")).toBe("false");
    });
    fireEvent.blur(input);
    await waitFor(() => {
      expect(input.value).toBe("Xưởng lụa Vạn Phúc");
    });
  });

  it("không thấy thì cho thêm mới ngay; chọn dòng đó gọi onCreate với chữ đã gõ", async () => {
    const onCreate = vi.fn();
    render(<Box onCreate={onCreate} />);
    typeIn(screen.getByRole("combobox"), "Xưởng Lan");
    fireEvent.click(await screen.findByRole("option", { name: 'Thêm "Xưởng Lan" làm nhà cung cấp mới' }));
    expect(onCreate).toHaveBeenCalledWith("Xưởng Lan");
  });

  it("không có onCreate thì không hiện dòng thêm mới, báo 'Không có kết quả'", async () => {
    render(<Box />);
    typeIn(screen.getByRole("combobox"), "qqq");
    expect(await screen.findByText("Không có kết quả.")).toBeTruthy();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("mục bị khóa (disabled): Enter bằng bàn phím cũng không chọn được", async () => {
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
    await openByKey(input, 2);
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(input);
    fireEvent.click(await screen.findByRole("option", { name: "Kho B" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(onChange).not.toHaveBeenCalledWith("b");
  });

  it("chữ trùng đúng một mục có sẵn thì không mời thêm mới", async () => {
    render(<Box onCreate={vi.fn()} />);
    typeIn(screen.getByRole("combobox"), "xưởng lụa vạn phúc");
    await screen.findAllByRole("option");
    expect(screen.queryByRole("option", { name: /Thêm/u })).toBeNull();
  });

  it("bắt buộc: rời ô khi chưa chọn báo lỗi; rời ô mà chữ gõ dở bị bỏ, ô trở về mục đã chọn", async () => {
    render(<Box required />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    typeIn(input, "xu");
    fireEvent.blur(input);
    expect(await screen.findByText("Chưa chọn nhà cung cấp.")).toBeTruthy();
    await waitFor(() => {
      expect(input.value).toBe("");
    });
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
  it("hiện các mục đã chọn thành thẻ có ×; bấm × bỏ mục đó", async () => {
    render(<Tags />);
    expect(screen.getByText("Khách quen")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ Khách quen" }));
    await waitFor(() => {
      expect(screen.queryByText("Khách quen")).toBeNull();
    });
  });

  it("danh sách chỉ liệt kê mục chưa chọn; chọn thêm thì thành thẻ", async () => {
    render(<Tags />);
    const input = screen.getByRole("combobox", { name: "Nhãn" });
    fireEvent.click(input);
    await screen.findAllByRole("option");
    expect(texts()).toEqual(["Khách sỉ", "VIP"]);
    fireEvent.click(screen.getByRole("option", { name: "VIP" }));
    expect(await screen.findByRole("button", { name: "Bỏ VIP" })).toBeTruthy();
  });

  it("mục khóa không thêm được bằng Enter", async () => {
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
    input.focus();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    await screen.findAllByRole("option");
    fireEvent.keyDown(input, { key: "Enter" });
    await new Promise((r) => setTimeout(r, 20));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Backspace khi ô trống bỏ thẻ cuối; có onCreate thì Enter thêm nhãn mới gõ", async () => {
    const onCreate = vi.fn();
    render(<Tags onCreate={onCreate} />);
    const input = screen.getByRole("combobox", { name: "Nhãn" });
    typeIn(input, "Hay đổi size");
    await screen.findByRole("option", { name: 'Thêm "Hay đổi size"' });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledWith("Hay đổi size");
    });
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Backspace" });
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Bỏ Khách quen" })).toBeNull();
    });
  });
});

describe("selectTestkit với Combobox (Task 704)", () => {
  it("changeValue chọn theo giá trị, selectedValue đọc giá trị, optionValues liệt kê", async () => {
    const { changeValue, optionValues, selectedValue } = await import("./selectTestkit");
    render(<Box />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    expect(optionValues(input)).toEqual(["s12", "s4", "s9"]);
    changeValue(input, "s9");
    await waitFor(() => {
      expect(selectedValue(input)).toBe("s9");
    });
    expect(input.value).toBe("Cửa hàng Đức Minh");
  });
});
