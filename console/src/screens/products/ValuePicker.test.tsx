// @vitest-environment jsdom
// Enter trong ô chọn màu, size: chọn giá trị gần đúng thay vì tạo mới, chỉ thêm khi không giá trị nào khớp, không bỏ chọn.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ValuePicker } from "./ValuePicker";

const options = ["Đen", "Đỏ ruby", "Hồng ruby"].map((value, i) => ({ id: String(i), value }));

const open = (selected: readonly string[] = []) => {
  const on = { pick: vi.fn(), remove: vi.fn(), add: vi.fn() };
  render(
    <ValuePicker
      label="Màu sắc"
      noun="màu"
      options={options}
      selected={selected}
      onPick={on.pick}
      onRemove={on.remove}
      onAdd={on.add}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Chọn màu" }));
  const input = screen.getByPlaceholderText("Gõ để tìm hoặc thêm màu");
  const type = (value: string) => fireEvent.change(input, { target: { value } });
  const enter = () => fireEvent.keyDown(input, { key: "Enter" });
  const rows = () => screen.queryAllByRole("option").map((o) => o.textContent.trim());
  return { ...on, type, enter, rows };
};

afterEach(cleanup);

it("gõ một phần tên rồi Enter: chọn giá trị khớp đầu tiên, dòng Thêm ở cuối", async () => {
  const p = open();
  p.type("ruby");
  await vi.waitFor(() => {
    expect(p.rows()).toEqual(["Đỏ ruby", "Hồng ruby", "Thêm màu 'ruby'"]);
  });
  p.enter();
  expect(p.pick).toHaveBeenCalledWith(options[1]);
  expect(p.add).not.toHaveBeenCalled();
});

it("không giá trị nào khớp: dòng Thêm đứng đầu, Enter là thêm", async () => {
  const p = open();
  p.type("Cốm");
  await vi.waitFor(() => {
    expect(p.rows()).toEqual(["Thêm màu 'Cốm'"]);
  });
  p.enter();
  expect(p.add).toHaveBeenCalledWith("Cốm");
});

it("chỉ khác giá trị đã có ở dấu: dòng Thêm đứng đầu, Enter không chọn nhầm cái cũ", async () => {
  const p = open();
  p.type("Đèn");
  await vi.waitFor(() => {
    expect(p.rows()).toEqual(["Thêm màu 'Đèn'", "Đen"]);
  });
  p.enter();
  expect(p.add).toHaveBeenCalledWith("Đèn");
  expect(p.pick).not.toHaveBeenCalled();
});

it("giá trị đã chọn không chiếm dòng Enter; Enter vào nó không bỏ chọn, bấm thì bỏ", async () => {
  const p = open(["Đỏ ruby"]);
  p.type("ruby");
  await vi.waitFor(() => {
    expect(p.rows()).toEqual(["Hồng ruby", "Đỏ ruby", "Thêm màu 'ruby'"]);
  });
  p.enter();
  expect(p.pick).toHaveBeenCalledWith(options[2]);
  p.type("đỏ ruby");
  await vi.waitFor(() => {
    expect(p.rows()).toEqual(["Đỏ ruby"]);
  });
  p.enter();
  expect(p.remove).not.toHaveBeenCalled();
  p.type("");
  fireEvent.click(screen.getByRole("option", { name: "Đỏ ruby" }));
  expect(p.remove).toHaveBeenCalledWith("Đỏ ruby");
});
