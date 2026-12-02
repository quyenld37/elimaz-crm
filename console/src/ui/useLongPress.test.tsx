// @vitest-environment jsdom
// Nhấn lâu (Task 646, D5/G9): giữ 500 ms bằng ngón tay hay bút thì gọi việc; chuột, nhả sớm, kéo đi thì thôi; sau khi
// đã nhấn lâu, click kế tiếp không lọt tới việc bấm thường của thẻ.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLongPress } from "./useLongPress";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Card({ onLong, onTap, disabled }: { onLong: () => void; onTap: () => void; disabled?: boolean }) {
  const bind = useLongPress({ disabled });
  return (
    <div role="button" tabIndex={0} onClick={onTap} {...bind(onLong)}>
      Đơn DH1024
    </div>
  );
}

function down(el: Element, pointerType = "touch", x = 0, y = 0) {
  fireEvent.pointerDown(el, { pointerType, clientX: x, clientY: y });
}
function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("useLongPress", () => {
  it("giữ 500 ms bằng ngón tay: gọi một lần; click ngay sau đó bị chặn, click lần sau thì không", () => {
    const onLong = vi.fn();
    const onTap = vi.fn();
    render(<Card onLong={onLong} onTap={onTap} />);
    const card = screen.getByRole("button", { name: "Đơn DH1024" });
    down(card);
    wait(499);
    expect(onLong).not.toHaveBeenCalled();
    wait(1);
    expect(onLong).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(card, { pointerType: "touch" });
    fireEvent.click(card);
    expect(onTap).not.toHaveBeenCalled();
    down(card);
    fireEvent.pointerUp(card, { pointerType: "touch" });
    fireEvent.click(card);
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onLong).toHaveBeenCalledTimes(1);
  });

  it("bút cũng tính; chuột thì không", () => {
    const onLong = vi.fn();
    render(<Card onLong={onLong} onTap={() => undefined} />);
    const card = screen.getByRole("button", { name: "Đơn DH1024" });
    down(card, "mouse");
    wait(800);
    expect(onLong).not.toHaveBeenCalled();
    fireEvent.pointerUp(card, { pointerType: "mouse" });
    down(card, "pen");
    wait(500);
    expect(onLong).toHaveBeenCalledTimes(1);
  });

  it("nhả sớm, kéo quá 10 px (đang cuộn), pointercancel, rời thẻ: hủy", () => {
    const onLong = vi.fn();
    render(<Card onLong={onLong} onTap={() => undefined} />);
    const card = screen.getByRole("button", { name: "Đơn DH1024" });
    down(card);
    wait(200);
    fireEvent.pointerUp(card, { pointerType: "touch" });
    wait(500);
    down(card, "touch", 0, 0);
    fireEvent.pointerMove(card, { pointerType: "touch", clientX: 3, clientY: 6 });
    wait(100);
    fireEvent.pointerMove(card, { pointerType: "touch", clientX: 0, clientY: 14 });
    wait(500);
    down(card);
    fireEvent.pointerCancel(card, { pointerType: "touch" });
    wait(500);
    down(card);
    fireEvent.pointerLeave(card, { pointerType: "touch" });
    wait(500);
    expect(onLong).not.toHaveBeenCalled();
  });

  it("dịch nhẹ dưới 10 px vẫn tính; menu ngữ cảnh của trình duyệt bị chặn khi đang giữ", () => {
    const onLong = vi.fn();
    render(<Card onLong={onLong} onTap={() => undefined} />);
    const card = screen.getByRole("button", { name: "Đơn DH1024" });
    down(card, "touch", 0, 0);
    fireEvent.pointerMove(card, { pointerType: "touch", clientX: 4, clientY: 5 });
    const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    card.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    wait(500);
    expect(onLong).toHaveBeenCalledTimes(1);
  });

  it("disabled: không gọi; gỡ thẻ khi đang giữ thì không gọi sau đó", () => {
    const onLong = vi.fn();
    const { rerender, unmount } = render(<Card onLong={onLong} onTap={() => undefined} disabled />);
    down(screen.getByRole("button", { name: "Đơn DH1024" }));
    wait(600);
    expect(onLong).not.toHaveBeenCalled();
    rerender(<Card onLong={onLong} onTap={() => undefined} />);
    down(screen.getByRole("button", { name: "Đơn DH1024" }));
    wait(100);
    unmount();
    wait(600);
    expect(onLong).not.toHaveBeenCalled();
  });
});
