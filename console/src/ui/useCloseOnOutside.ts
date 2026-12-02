import { useEffect, type RefObject } from "react";

/** Khi `open`, bấm chuột ra ngoài `root` thì gọi `close` (menu, ô chọn thả xuống). */
export function useCloseOnOutside(open: boolean, root: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (e.target instanceof Node && root.current?.contains(e.target) !== true) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, root, close]);
}
