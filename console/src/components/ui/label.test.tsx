// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Label } from "./label";

test("dấu * cuối nhãn ô bắt buộc màu đỏ, tên ô giữ nguyên", () => {
  render(
    <>
      <Label htmlFor="a">Tên *</Label>
      <input id="a" />
      <Label htmlFor="b">Ghi chú</Label>
      <input id="b" />
    </>,
  );
  expect(screen.getByText("*").className).toContain("text-destructive");
  expect(screen.getByLabelText("Tên *").id).toBe("a");
  expect(screen.getByLabelText("Ghi chú").id).toBe("b");
});
