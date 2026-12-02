// @vitest-environment jsdom
// Khung form (Task 634; mockup bộ component mục 2 "Lỗi ngay ô nhập", mục 9 bước 4): kiểm khi rời ô VÀ khi bấm Lưu;
// bấm Lưu lúc còn lỗi thì không gửi, cuộn tới ô lỗi đầu tiên và báo "Còn N ô cần sửa".
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./Button";
import { MoneyField, TextField } from "./Fields";
import { Form } from "./Form";

afterEach(() => {
  cleanup();
});

function Product({ onSubmit, busy }: { onSubmit: () => void; busy?: boolean }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState<number | null>(null);
  const [note, setNote] = useState("");
  return (
    <Form onSubmit={onSubmit} busy={busy} aria-label="Thêm mẫu">
      <TextField label="Tên mẫu" required value={name} onChange={setName} placeholder="VD: Đầm suông công sở" />
      <MoneyField label="Giá bán" required value={price} onChange={setPrice} min={1} />
      <TextField label="Ghi chú" value={note} onChange={setNote} placeholder="VD: Hàng về thứ Hai" />
      <Button type="submit" variant="primary">
        Thêm mẫu
      </Button>
    </Form>
  );
}

describe("Form", () => {
  it("chưa bấm Lưu: ô trống chưa chạm không báo lỗi", () => {
    render(<Product onSubmit={vi.fn()} />);
    expect(screen.queryByText("Chưa nhập tên mẫu.")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("bấm Lưu khi còn lỗi: không gửi, mọi ô lỗi hiện lỗi, báo 'Còn 2 ô cần sửa', focus và cuộn tới ô đầu", () => {
    const submit = vi.fn();
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    render(<Product onSubmit={submit} />);
    fireEvent.click(screen.getByRole("button", { name: "Thêm mẫu" }));
    expect(submit).not.toHaveBeenCalled();
    expect(screen.getByText("Chưa nhập tên mẫu.")).toBeTruthy();
    expect(screen.getByText("Chưa nhập giá bán.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Còn 2 ô cần sửa. Đã cuộn tới ô đầu tiên.");
    const first = screen.getByLabelText(/Tên mẫu/u);
    expect(document.activeElement).toBe(first);
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled.mock.contexts[0]).toBe(first);
  });

  it("sửa bớt lỗi thì số ô cần sửa giảm theo; sửa hết thì câu báo biến mất và bấm Lưu gửi đúng một lần", () => {
    const submit = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
    render(<Product onSubmit={submit} />);
    fireEvent.click(screen.getByRole("button", { name: "Thêm mẫu" }));
    fireEvent.change(screen.getByLabelText(/Tên mẫu/u), { target: { value: "Áo sơ mi lụa" } });
    expect(screen.getByRole("alert").textContent).toContain("Còn 1 ô cần sửa.");
    // Lỗi kiểm tại chỗ (giá 0) cũng tính là ô cần sửa.
    fireEvent.change(screen.getByLabelText(/Giá bán/u), { target: { value: "0" } });
    expect(screen.getByText("Tối thiểu 1 đ.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Giá bán/u), { target: { value: "289000" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Thêm mẫu" }));
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("đủ ngay từ đầu: bấm Lưu gửi, không hiện câu báo; Enter trong ô cũng gửi", () => {
    const submit = vi.fn();
    function Filled() {
      const [name, setName] = useState("Áo");
      return (
        <Form onSubmit={submit} aria-label="Sửa tên">
          <TextField label="Tên mẫu" required value={name} onChange={setName} placeholder="VD: Áo" />
          <Button type="submit">Lưu</Button>
        </Form>
      );
    }
    render(<Filled />);
    fireEvent.submit(screen.getByRole("form", { name: "Sửa tên" }));
    expect(submit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("đang lưu (busy): bấm Lưu không gửi lại", () => {
    const submit = vi.fn();
    function Busy() {
      const [name, setName] = useState("Áo");
      return (
        <Form onSubmit={submit} busy aria-label="Sửa tên">
          <TextField label="Tên mẫu" required value={name} onChange={setName} placeholder="VD: Áo" />
        </Form>
      );
    }
    render(<Busy />);
    fireEvent.submit(screen.getByRole("form", { name: "Sửa tên" }));
    expect(submit).not.toHaveBeenCalled();
  });

  it("ô bị khóa không tính là ô cần sửa", () => {
    const submit = vi.fn();
    render(
      <Form onSubmit={submit} aria-label="Khóa">
        <TextField label="Kho" required disabled value="" onChange={vi.fn()} placeholder="VD: Kho chính" />
      </Form>,
    );
    fireEvent.submit(screen.getByRole("form", { name: "Khóa" }));
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
