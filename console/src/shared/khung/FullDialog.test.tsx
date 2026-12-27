// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FullDialog } from "./FullDialog";
import { Popup } from "./Popup";

const listeners = new Set<() => void>();
const resize = (width: number) => {
  act(() => {
    vi.stubGlobal("innerWidth", width);
    for (const l of [...listeners]) l();
  });
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return window.innerWidth < 768;
    },
    media: query,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  }));
});
afterEach(() => {
  cleanup();
  listeners.clear();
  vi.unstubAllGlobals();
});

it.each([
  ["xoay ngang", 390, 844],
  ["xoay dọc", 844, 390],
])("%s máy khi đang nhập thì chữ đã gõ còn nguyên", (_, from, to) => {
  resize(from);
  render(
    <FullDialog title="Nhập kho" text="" onClose={() => undefined}>
      <input aria-label="Ghi chú" />
    </FullDialog>,
  );
  fireEvent.change(screen.getByLabelText("Ghi chú"), { target: { value: "đang gõ" } });
  resize(to);
  expect(screen.getByLabelText<HTMLInputElement>("Ghi chú").value).toBe("đang gõ");
});

function Opener({ children }: { children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Mở
      </button>
      {open &&
        children(() => {
          setOpen(false);
        })}
    </>
  );
}

// Nơi gọi tháo hộp khi đóng (không có DialogTrigger): focus phải về nút đã mở.
it.each([
  [
    "FullDialog",
    (close: () => void) => (
      <FullDialog title="Phiếu" text="" onClose={close}>
        <input aria-label="Ghi chú" />
      </FullDialog>
    ),
  ],
  [
    "Popup",
    (close: () => void) => (
      <Popup icon={Trash2} title="Xóa" text="" onClose={close}>
        <input aria-label="Lý do" />
      </Popup>
    ),
  ],
])("đóng %s thì focus về nút đã mở", async (_, dialog) => {
  resize(1200);
  render(<Opener>{dialog}</Opener>);
  const open = screen.getByRole("button", { name: "Mở" });
  open.focus();
  fireEvent.click(open);
  fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(open);
  });
});
