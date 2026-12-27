import { useEffect, useRef } from "react";

/** Điện thoại: hàng tab dài hơn màn thì cuộn tới tab đang đứng. `counted`: số đếm về sau làm hàng dài thêm, cuộn lại. */
export function useTabInView(tab: string, counted = true) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bar.current?.querySelector('[data-state="active"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab, counted]);
  return bar;
}
