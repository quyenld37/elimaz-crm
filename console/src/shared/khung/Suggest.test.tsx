// @vitest-environment jsdom
// Gõ rồi Enter phải chọn được ngay, cả khi danh sách vừa được thay bằng kết quả tìm từ máy chủ.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Suggest } from "./Suggest";

afterEach(cleanup);

const setup = (first: readonly string[]) => {
  const onPick = vi.fn();
  const ui = (items: readonly string[] | undefined, off: readonly string[] = []) => (
    <Suggest
      aria-label="Tìm"
      value="cau"
      onValue={vi.fn()}
      items={items}
      loading={false}
      empty="Không có"
      itemKey={(x) => x}
      disabledItem={(x) => off.includes(x)}
      render={(x) => x}
      onPick={onPick}
    />
  );
  const { rerender } = render(ui(first));
  const box = screen.getByLabelText("Tìm");
  fireEvent.focus(box);
  const press = (key: string) => {
    fireEvent.keyDown(box, { key });
  };
  return {
    onPick,
    press,
    show: (items: readonly string[] | undefined, off?: readonly string[]) => {
      rerender(ui(items, off));
    },
  };
};

it("danh sách đổi hẳn: Enter chọn dòng đầu của danh sách mới", () => {
  const s = setup(["Ba Đình", "Ngọc Hà"]);
  s.show([]);
  s.show(["Cầu Giấy", "Cầu Ông Lãnh"]);
  s.press("Enter");
  expect(s.onPick).toHaveBeenCalledExactlyOnceWith("Cầu Giấy");
});

it("mũi tên xuống rồi Enter chọn dòng thứ hai; danh sách thêm dòng thì vẫn giữ dòng đang chọn", () => {
  const s = setup(["Cầu Giấy", "Cầu Ông Lãnh"]);
  s.press("ArrowDown");
  s.show(["Cầu Kè", "Cầu Giấy", "Cầu Ông Lãnh"]);
  s.press("Enter");
  expect(s.onPick).toHaveBeenCalledExactlyOnceWith("Cầu Ông Lãnh");
});

it("dòng đầu bị khóa: Enter chọn dòng đầu bấm được", () => {
  const s = setup(["Ba Đình"]);
  s.show([]);
  s.show(["Cầu Giấy", "Cầu Ông Lãnh"], ["Cầu Giấy"]);
  s.press("Enter");
  expect(s.onPick).toHaveBeenCalledExactlyOnceWith("Cầu Ông Lãnh");
});

it("con trỏ bị giật khỏi ô rồi bấm lại vào ô: ô có con trỏ, rời ô thì danh sách đóng", () => {
  setup(["Cầu Giấy"]);
  const box = screen.getByLabelText("Tìm");
  fireEvent.blur(box);
  fireEvent.click(box);
  expect(document.activeElement).toBe(box);
  expect(screen.queryByRole("option")).not.toBeNull();
  fireEvent.blur(box);
  expect(screen.queryByRole("option")).toBeNull();
});
