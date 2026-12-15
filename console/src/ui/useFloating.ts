// Danh sách xổ (ô chọn, menu "⋯") bám màn hình bằng position: fixed, tính theo phần tử cha (khung ô / nút): khung bảng,
// thẻ, modal có overflow không cắt mất nữa (lỗi 16/12: dòng cuối bảng, đáy modal bị che). Dưới hết chỗ thì lật lên.
import { useLayoutEffect, useRef } from "react";

const GAP = 4;
const EDGE = 8;

/** Vị trí của danh sách xổ cao `h` cạnh khung `a` trong màn cao `vh`. */
export function placeBelowOrAbove(a: { top: number; bottom: number }, h: number, vh: number) {
  const below = vh - a.bottom - GAP - EDGE;
  const above = a.top - GAP - EDGE;
  const up = h > below && above > below;
  const room = Math.max(0, up ? above : below);
  const shown = Math.min(h, room);
  return { top: up ? a.top - GAP - shown : a.bottom + GAP, maxHeight: room };
}

/** `align`: "stretch" rộng bằng khung (ô chọn), "end" canh phải theo nút (menu). */
export function useFloating<T extends HTMLElement>(align: "stretch" | "end") {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const anchor = el?.parentElement;
    if (!el || !anchor) return;
    const place = () => {
      const a = anchor.getBoundingClientRect();
      el.style.maxHeight = "";
      const natural = Math.min(el.scrollHeight, parseFloat(getComputedStyle(el).maxHeight) || Infinity);
      const p = placeBelowOrAbove(a, natural, window.innerHeight);
      el.style.position = "fixed";
      el.style.top = `${String(p.top)}px`;
      el.style.maxHeight = `${String(Math.min(natural, p.maxHeight))}px`;
      el.style.overflowY = "auto";
      if (align === "stretch") {
        el.style.left = `${String(a.left)}px`;
        el.style.width = `${String(a.width)}px`;
        el.style.right = "auto";
      } else {
        el.style.left = "auto";
        el.style.right = `${String(document.documentElement.clientWidth - a.right)}px`;
      }
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  });
  return ref;
}
