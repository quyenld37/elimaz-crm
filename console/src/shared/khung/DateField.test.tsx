// @vitest-environment jsdom
// Chọn ngày xong lịch phải đóng, cả khi bấm lại đúng ngày đang chọn.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DateField } from "./DateField";

afterEach(cleanup);

it.each([
  ["bấm lại ngày đang chọn: đóng lịch, giữ nguyên ngày", /ngày 29 tháng 12/, []],
  ["bấm ngày khác: đóng lịch, đổi ngày", /ngày 30 tháng 12/, [["2026-12-30"]]],
])("%s", (_, day, calls) => {
  const onChange = vi.fn();
  render(<DateField label="Từ ngày" value="2026-12-29" onChange={onChange} />);
  fireEvent.click(screen.getByLabelText("Từ ngày: 29/12/2026"));
  fireEvent.click(screen.getByRole("button", { name: day }));
  expect(onChange.mock.calls).toEqual(calls);
  expect(screen.queryByRole("grid")).toBeNull();
});
