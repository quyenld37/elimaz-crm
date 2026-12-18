// @vitest-environment jsdom
// Thanh Lưu và khối lỗi của form dài (Task 717): Ctrl/⌘ S, dòng trạng thái, bấm lỗi nhảy tới ô.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorSummary, FormBar } from "./form";

afterEach(cleanup);

function ctrlS(meta = false): KeyboardEvent {
  const e = new KeyboardEvent("keydown", { key: "s", ctrlKey: !meta, metaKey: meta, bubbles: true, cancelable: true });
  act(() => {
    window.dispatchEvent(e);
  });
  return e;
}

describe("FormBar", () => {
  it("Ctrl S và ⌘ S lưu khi có thay đổi, luôn chặn hộp Lưu trang của trình duyệt", () => {
    const onSave = vi.fn();
    render(<FormBar title="Áo sơ mi lụa" dirty onSave={onSave} />);
    expect(ctrlS().defaultPrevented).toBe(true);
    ctrlS(true);
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it("không có thay đổi hay đang lưu: Ctrl S không lưu (vẫn chặn), nút Lưu khóa", () => {
    const onSave = vi.fn();
    const { rerender } = render(<FormBar title="Áo" dirty={false} onSave={onSave} />);
    expect(ctrlS().defaultPrevented).toBe(true);
    expect(screen.getByRole("button", { name: "Lưu" }).hasAttribute("disabled")).toBe(true);
    rerender(<FormBar title="Áo" dirty saving onSave={onSave} />);
    ctrlS();
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText("Đang lưu…")).toBeTruthy();
  });

  it("dòng trạng thái: lỗi > có thay đổi > ghi chú; Hủy thay đổi chỉ hiện khi có thay đổi", () => {
    const onReset = vi.fn();
    const { rerender } = render(
      <FormBar title="Áo" note="Sửa lần cuối 14:02" dirty={false} onSave={vi.fn()} onReset={onReset} />,
    );
    expect(screen.getByText("Sửa lần cuối 14:02")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Hủy thay đổi" })).toBeNull();
    rerender(<FormBar title="Áo" dirty onSave={vi.fn()} onReset={onReset} />);
    expect(screen.getByText("Có thay đổi chưa lưu")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hủy thay đổi" }));
    expect(onReset).toHaveBeenCalledOnce();
    rerender(<FormBar title="Áo" dirty errorCount={2} onSave={vi.fn()} />);
    expect(screen.getByText("Chưa lưu: 2 lỗi cần sửa")).toBeTruthy();
  });

  it("phím khác (Ctrl Shift S, chữ s thường) không lưu", () => {
    const onSave = vi.fn();
    render(<FormBar title="Áo" dirty onSave={onSave} />);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, shiftKey: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "s" }));
    });
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("ErrorSummary", () => {
  it("tóm tắt số lỗi; bấm tên ô thì focus ô đó; lỗi chung không có nút", () => {
    render(
      <>
        <input id="ten" aria-label="Tên" />
        <ErrorSummary
          errors={[{ field: "ten", label: "Tên sản phẩm", text: "đang trống." }, { text: "SKU trùng ở 2 biến thể." }]}
        />
      </>,
    );
    expect(screen.getByText("Chưa lưu được: 2 lỗi cần sửa")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tên sản phẩm" }));
    expect(document.activeElement?.id).toBe("ten");
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("không có lỗi: không vẽ gì", () => {
    const { container } = render(<ErrorSummary errors={[]} />);
    expect(container.innerHTML).toBe("");
  });
});
