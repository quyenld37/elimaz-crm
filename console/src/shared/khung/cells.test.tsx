// @vitest-environment jsdom
// Chữ cố ý cắt (Code cut, OneLine, Clamp) và nhãn "+N": bấm, chạm vào chữ đang bị cắt thì ô nổi hiện đủ và cú bấm không
// đi tiếp; chữ đủ thì cú bấm đi tiếp; chữ nằm trong nút thì cú bấm thuộc về nút (luật chủ shop: không gì chỉ hiện khi
// rê chuột).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Clamp, Code, MoreTag, OneLine } from "./cells";

const LONG = "DH0001236-DAI-QUA-KHONG-VUA-O";

afterEach(() => {
  cleanup();
});

/** Vẽ node trong một dòng bấm được; `size` giả kích thước chữ (jsdom không dàn trang). */
function setup(node: ReactNode, text: string, size: { sw: number; sh: number }) {
  const onRow = vi.fn();
  render(<div onClick={onRow}>{node}</div>);
  const el = screen.getByText(text);
  Object.defineProperty(el, "scrollWidth", { value: size.sw });
  Object.defineProperty(el, "clientWidth", { value: 80 });
  Object.defineProperty(el, "scrollHeight", { value: size.sh });
  Object.defineProperty(el, "clientHeight", { value: 40 });
  return { el, onRow };
}

describe("chữ cố ý cắt", () => {
  it("Code cut đang bị cắt: bấm thì ô nổi hiện đủ mã, dòng không nhận cú bấm", async () => {
    const { el, onRow } = setup(<Code cut>{LONG}</Code>, LONG, { sw: 300, sh: 20 });
    expect(el.hasAttribute("data-cat-chu")).toBe(true);
    fireEvent.click(el);
    expect((await screen.findByRole("dialog")).textContent).toBe(LONG);
    expect(onRow).not.toHaveBeenCalled();
  });

  it("OneLine đủ chữ: bấm thì không có ô nổi, dòng nhận cú bấm", () => {
    const { el, onRow } = setup(<OneLine text={LONG} />, LONG, { sw: 80, sh: 20 });
    fireEvent.click(el);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onRow).toHaveBeenCalledOnce();
  });

  it("Clamp bị cắt dòng (cao hơn khung): bấm thì ô nổi hiện đủ", async () => {
    const { el } = setup(<Clamp text={LONG} />, LONG, { sw: 80, sh: 120 });
    fireEvent.click(el);
    expect((await screen.findByRole("dialog")).textContent).toBe(LONG);
  });

  it("OneLine bị cắt nằm trong nút: cú bấm thuộc về nút, không mở ô nổi", () => {
    const onButton = vi.fn();
    const { el } = setup(
      <button type="button" onClick={onButton}>
        <OneLine text={LONG} />
      </button>,
      LONG,
      { sw: 300, sh: 20 },
    );
    fireEvent.click(el);
    expect(onButton).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("OneLine bị cắt trong dòng mở được của ListDetail (data-row): cú bấm mở dòng, không mở ô nổi", () => {
    const onOpen = vi.fn();
    const { el } = setup(
      <div data-row="o1" onClick={onOpen}>
        <OneLine text={LONG} />
      </div>,
      LONG,
      { sw: 300, sh: 20 },
    );
    fireEvent.click(el);
    expect(onOpen).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it('nhãn "+N": bấm thì ô nổi hiện các mục bị ẩn', async () => {
    const { el } = setup(<MoreTag hidden={["Áo", "Váy"]} />, "+2", { sw: 20, sh: 20 });
    fireEvent.click(el);
    expect((await screen.findByRole("dialog")).textContent).toBe("Áo, Váy");
  });
});
