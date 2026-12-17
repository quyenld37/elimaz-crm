import { useEffect, type RefObject } from "react";

type Ref = RefObject<HTMLElement | null>;

/** Khi `open`, bấm chuột ra ngoài `root` (hoặc ngoài mọi khung trong danh sách) thì gọi `close` (menu, ô chọn thả
 * xuống). Lớp nổi Radix (portal ra ngoài khung) tính là trong khung. */
export function useCloseOnOutside(open: boolean, root: Ref | readonly Ref[], close: () => void) {
  useEffect(() => {
    if (!open) return;
    const roots = Array.isArray(root) ? root : [root];
    const onDown = (e: MouseEvent) => {
      const t = e.target;
      if (!(t instanceof Element) || roots.some((r: Ref) => r.current?.contains(t) === true)) return;
      // Bấm trong lớp nổi của Radix (danh sách ô chọn, lịch, menu mở từ trong khung) là bấm trong khung.
      if (t.closest("[data-radix-popper-content-wrapper]") !== null) return;
      close();
    };
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, root, close]);
}
