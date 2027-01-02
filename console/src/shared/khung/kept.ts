// Danh sách nhớ chỗ đang xem. Sang màn khác (hóa đơn, khách, sản phẩm…) rồi đóng hay Back thì về đúng ô tìm, trang và
// chỗ đang cuộn. Nhớ theo từng bước của lịch sử trình duyệt: bấm lại mục menu là bước mới nên danh sách mới tinh. Chỉ nằm
// trong bộ nhớ vì có thể là SĐT khách; tải lại trang, đăng xuất là hết.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

/** Mỗi lần đổi bộ lọc là một bước mới: chỉ giữ chừng này, bỏ bước cũ nhất. */
const MAX_KEPT = 100;

export function keptMap<T>() {
  const map = new Map<string, T>();
  return {
    get: (key: string) => map.get(key),
    put: (key: string, value: T) => {
      map.delete(key);
      map.set(key, value);
      for (const old of map.keys()) {
        if (map.size <= MAX_KEPT) break;
        map.delete(old);
      }
    },
  };
}

/** useState nhớ được khi quay lại. Gọi ngoài component, mỗi ô một lần: `const useText = keptState("")`. */
export function keptState<T>(initial: T) {
  const kept = keptMap<T>();
  return function useKept() {
    const step = useLocation().key;
    const state = useState<T>(() => kept.get(step) ?? initial);
    const [value] = state;
    useEffect(() => {
      kept.put(step, value);
    }, [step, value]);
    return state;
  };
}

const tops = keptMap<number>();

/** Phần tử thật sự cuộn: khung của danh sách, hoặc (điện thoại) cả trang. */
function scrollerOf(el: HTMLElement): Element {
  for (let e: HTMLElement | null = el; e !== null; e = e.parentElement) {
    if (/auto|scroll/u.test(getComputedStyle(e).overflowY)) return e;
  }
  return document.scrollingElement ?? document.documentElement;
}

/**
 * Ref của khung cuộn. `at` đổi (bộ lọc, trang) thì về đầu; quay lại màn thì về chỗ cũ khi đã có dữ liệu (`ready`).
 */
export function useKeptScroll(at: string, ready: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef(at);
  const slot = `${useLocation().key} ${at}`;
  const [start] = useState(() => tops.get(slot));
  const waiting = useRef(start);
  useEffect(() => {
    if (shown.current === at) return;
    shown.current = at;
    waiting.current = undefined;
    if (ref.current !== null) ref.current.scrollTop = 0;
  }, [at]);
  useLayoutEffect(() => {
    if (!ready || waiting.current === undefined || ref.current === null) return;
    scrollerOf(ref.current).scrollTop = waiting.current;
    waiting.current = undefined;
  }, [ready]);
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      if (el !== null) tops.put(slot, waiting.current ?? scrollerOf(el).scrollTop);
    };
  }, [slot]);
  return ref;
}
