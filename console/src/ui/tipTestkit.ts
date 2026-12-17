// Test: đọc chữ của Tip (Tooltip shadcn) gắn trên một phần tử: focus mở Tooltip, đọc vai tooltip, blur đóng lại.
// findTip: tìm phần tử có Tip đúng chữ (thay getByTitle), trong một vùng hoặc cả trang.
import { act, fireEvent } from "@testing-library/react";

export function tipOf(el: Element | null | undefined): string | null {
  if (!(el instanceof HTMLElement)) return null;
  const trigger = el.closest<HTMLElement>("[data-slot=tooltip-trigger]");
  if (trigger === null) return null;
  act(() => {
    fireEvent.focus(trigger);
  });
  const id = trigger.getAttribute("aria-describedby");
  const text = id === null ? null : (document.getElementById(id)?.textContent ?? null);
  act(() => {
    fireEvent.blur(trigger);
  });
  return text;
}

export function findTip(text: string | RegExp, root: ParentNode = document): HTMLElement {
  const all = Array.from(root.querySelectorAll<HTMLElement>("[data-slot=tooltip-trigger]"));
  const hit = all.find((el) => {
    const t = tipOf(el);
    return t !== null && (typeof text === "string" ? t === text : text.test(t));
  });
  if (hit === undefined) throw new Error(`Không thấy phần tử có chữ rê chuột: ${String(text)}`);
  return hit;
}

/**
 * findTip khi dữ liệu còn đang tải (thay findByTitle). Không dùng waitFor: mở Tooltip đổi DOM, waitFor nghe DOM đổi
 * sẽ gọi lại chính nó mãi. Thử lại mỗi 20 ms, tối đa 1 giây như waitFor.
 */
export async function waitTip(text: string | RegExp, root: ParentNode = document): Promise<HTMLElement> {
  for (let i = 0; ; i++) {
    try {
      return findTip(text, root);
    } catch (e) {
      if (i >= 50) throw e;
      await act(() => new Promise((r) => setTimeout(r, 20)));
    }
  }
}
