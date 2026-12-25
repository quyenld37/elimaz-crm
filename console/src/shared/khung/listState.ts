// Trạng thái của danh sách: tham số trên đường link và con trỏ trang.
import { useState } from "react";

/** Sửa vài tham số, giữ phần còn lại (tab, ô số, số trang của danh sách); giá trị rỗng là bỏ. */
export function patchParams(prev: URLSearchParams, patch: Readonly<Record<string, string>>): URLSearchParams {
  const next = new URLSearchParams(prev);
  for (const [k, v] of Object.entries(patch)) {
    if (v === "") next.delete(k);
    else next.set(k, v);
  }
  return next;
}

/** Con trỏ các trang đã qua, thuộc về một bộ lọc: đổi bộ lọc là về trang đầu. */
export function useCursors(filter: object) {
  const key = JSON.stringify(filter);
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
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
      setAt({ key, cursors: next });
    },
  };
}
