// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog, Drawer } from "./Dialog";

afterEach(cleanup);

function scrim(): Element {
  const el = document.querySelector(".ui-scrim");
  if (el === null) throw new Error("không có lớp nền");
  return el;
}

function Plain(p: { onClose: () => void; busy?: boolean; dirty?: boolean }) {
  return (
    <Dialog open title="Xác nhận 3 đơn?" onClose={p.onClose} busy={p.busy} dirty={p.dirty} tone="info">
      <button>trong</button>
    </Dialog>
  );
}

describe("Dialog", () => {
  it("không vẽ gì khi đóng; mở thì có role dialog, tên theo tiêu đề, aria-modal", () => {
    const { rerender } = render(
      <Dialog open={false} title="T" onClose={() => undefined}>
        x
      </Dialog>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(
      <Dialog open title="Tiêu đề" onClose={() => undefined}>
        x
      </Dialog>,
    );
    const d = screen.getByRole("dialog", { name: "Tiêu đề" });
    expect(d.getAttribute("aria-modal")).toBe("true");
  });
  it("Esc và bấm nền đóng", () => {
    const onClose = vi.fn();
    render(<Plain onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(scrim());
    expect(onClose).toHaveBeenCalledTimes(2);
  });
  it("bấm trong hộp không đóng", () => {
    const onClose = vi.fn();
    render(<Plain onClose={onClose} />);
    fireEvent.mouseDown(screen.getByRole("button", { name: "trong" }));
    expect(onClose).not.toHaveBeenCalled();
  });
  it.each([{ busy: true }, { dirty: true }])("%o: Esc và bấm nền không đóng", (flag) => {
    const onClose = vi.fn();
    render(<Plain onClose={onClose} {...flag} />);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.mouseDown(scrim());
    expect(onClose).not.toHaveBeenCalled();
  });
  it("đang lưu khóa cả nút ✕", () => {
    render(
      <Dialog open title="T" tone="plain" busy onClose={() => undefined}>
        x
      </Dialog>,
    );
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Đóng" }).disabled).toBe(true);
  });
  it("focus vào phần tử đầu (hoặc data-autofocus) và trả về nút mở khi đóng", () => {
    function Host({ open }: { open: boolean }) {
      return (
        <>
          <button>mở</button>
          <Dialog open={open} title="T" onClose={() => undefined}>
            <button>một</button>
            <button data-autofocus="">hai</button>
          </Dialog>
        </>
      );
    }
    const { rerender } = render(<Host open={false} />);
    screen.getByRole("button", { name: "mở" }).focus();
    rerender(<Host open />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "hai" }));
    rerender(<Host open={false} />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "mở" }));
  });
  it("Tab quay vòng trong hộp", () => {
    render(
      <Dialog open title="T" tone="plain" onClose={() => undefined}>
        <button>cuối</button>
      </Dialog>,
    );
    const last = screen.getByRole("button", { name: "cuối" });
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Đóng" }));
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });
  it("hộp chồng: chỉ hộp trên cùng nhận Esc; khóa cuộn trang rồi trả lại", () => {
    const a = vi.fn();
    const b = vi.fn();
    const { rerender } = render(
      <>
        <Dialog open title="A" onClose={a}>
          a
        </Dialog>
        <Dialog open title="B" onClose={b}>
          b
        </Dialog>
      </>,
    );
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
    rerender(<></>);
    expect(document.body.style.overflow).toBe("");
  });
  it("chân hộp hiện nút do bên gọi đưa", () => {
    render(
      <Dialog open title="T" onClose={() => undefined} footer={<button>Nút chính</button>}>
        x
      </Dialog>,
    );
    expect(screen.getByRole("button", { name: "Nút chính" }).closest(".ui-dlg-f")).not.toBeNull();
  });
});

describe("Drawer", () => {
  it("là khung bên có tiêu đề, ✕ đóng, Esc đóng", () => {
    const onClose = vi.fn();
    render(
      <Drawer open title="DH0001236" onClose={onClose}>
        nội dung
      </Drawer>,
    );
    expect(screen.getByRole("dialog", { name: "DH0001236" }).className).toContain("ui-panel-drawer");
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
