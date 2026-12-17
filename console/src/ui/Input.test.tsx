// @vitest-environment jsdom
// Ô nhập rời của màn = Input, Textarea của shadcn (Task 704): nhận đủ thuộc tính như ô gốc.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Input, Textarea } from "./Input";

afterEach(cleanup);

describe("Input, Textarea", () => {
  it("giữ thuộc tính của ô gốc (nhãn, kiểu, inputMode, onChange); lớp của màn vẫn còn", () => {
    const onChange = vi.fn();
    render(<Input aria-label="Số lượng" type="text" inputMode="numeric" className="qty" onChange={onChange} />);
    const el = screen.getByRole("textbox", { name: "Số lượng" });
    expect(el.getAttribute("inputmode")).toBe("numeric");
    expect(el.classList.contains("qty")).toBe(true);
    expect(el.getAttribute("data-slot")).toBe("input");
    fireEvent.change(el, { target: { value: "3" } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("ô nhiều dòng là Textarea của shadcn, nhận rows", () => {
    render(<Textarea aria-label="Ghi chú" rows={3} />);
    const el = screen.getByRole("textbox", { name: "Ghi chú" });
    expect(el.tagName).toBe("TEXTAREA");
    expect(el.getAttribute("rows")).toBe("3");
    expect(el.getAttribute("data-slot")).toBe("textarea");
  });
});
