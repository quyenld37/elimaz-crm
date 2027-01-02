// Trạng thái của danh sách: tham số trên đường link và con trỏ trang.
import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { keptMap } from "./kept";

/** Sửa vài tham số, giữ phần còn lại (tab, ô số, số trang của danh sách); giá trị rỗng là bỏ. */
export function patchParams(prev: URLSearchParams, patch: Readonly<Record<string, string>>): URLSearchParams {
  const next = new URLSearchParams(prev);
  for (const [k, v] of Object.entries(patch)) {
    if (v === "") next.delete(k);
    else next.set(k, v);
  }
  return next;
}

/** Tham số trên đường link và hàm sửa vài tham số tại chỗ (không thêm bước Back). */
export function useLinkParams() {
  const [sp, setSp] = useSearchParams();
  const change = (patch: Readonly<Record<string, string>>) => {
    setSp((prev) => patchParams(prev, patch), { replace: true });
  };
  return [sp, change] as const;
}

interface Pages {
  key: string;
  cursors: string[];
  picked: ReadonlySet<string>;
}
const FIRST: Pages = { key: "", cursors: [], picked: new Set() };
const keptPages = keptMap<Pages>();

/** Trang và dòng tích của bộ lọc `key`, còn nguyên khi sang màn khác rồi quay lại. */
function usePages(key: string) {
  const step = useLocation().key;
  const state = useState<Pages>(() => keptPages.get(`${step} ${key}`) ?? FIRST);
  const [at] = state;
  useEffect(() => {
    if (at.key !== "") keptPages.put(`${step} ${at.key}`, at);
  }, [step, at]);
  return state;
}

/** Con trỏ các trang đã qua, thuộc về một bộ lọc: đổi bộ lọc là về trang đầu. */
export function useCursors(filter: object) {
  const key = JSON.stringify(filter);
  const [at, setAt] = usePages(key);
  const cursors = at.key === key ? at.cursors : [];
  const cursor = cursors.at(-1);
  return {
    /** Đổi khi bộ lọc đổi. */
    key,
    cursors,
    cursor,
    /** Thêm vào tham số gửi máy chủ. */
    page: cursor === undefined ? {} : { cursor },
    goTo: (next: string[]) => {
      setAt({ ...FIRST, key, cursors: next });
    },
  };
}

/** Như useCursors, thêm các dòng đã tích: trang và dòng tích thuộc về một bộ lọc; sang trang là bỏ tích. */
export function usePickedCursors(filter: object) {
  const key = JSON.stringify(filter);
  const [at, setAt] = usePages(key);
  const { cursors, picked } = at.key === key ? at : { cursors: [], picked: new Set<string>() };
  return {
    /** Đổi khi bộ lọc đổi. */
    key,
    cursors,
    cursor: cursors.at(-1),
    picked,
    goTo: (next: string[]) => {
      setAt({ key, cursors: next, picked: new Set() });
    },
    pick: (next: ReadonlySet<string>) => {
      setAt({ key, cursors, picked: next });
    },
    // Tính từ trạng thái mới nhất: tích dồn dập vẫn đủ dòng.
    toggle: (id: string, on: boolean) => {
      setAt((prev) => {
        const now = prev.key === key ? prev : { key, cursors, picked: new Set<string>() };
        const next = new Set(now.picked);
        if (on) next.add(id);
        else next.delete(id);
        return { ...now, picked: next };
      });
    },
  };
}
