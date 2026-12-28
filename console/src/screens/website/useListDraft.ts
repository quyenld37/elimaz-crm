// Bản nháp của một danh sách lưu một lần (banner, bộ phối): giữ bản máy chủ lúc bắt đầu sửa để biết có gì chưa lưu và để
// gộp khi người khác vừa lưu.
import { useState } from "react";
import { mergeConflict, type Conflict, type Picks } from "./mergeConflict";

export interface Snapshot<T> {
  revision: number;
  items: readonly T[];
}
interface Draft<T> {
  base: Snapshot<T>;
  items: readonly T[];
}

export interface ListDraft<T> {
  items: readonly T[];
  /** Số lần lưu của bản đang sửa dựa vào, gửi kèm khi lưu. */
  revision: number;
  dirty: boolean;
  change: (fn: (xs: readonly T[]) => readonly T[]) => void;
  /** Lưu xong, hoặc bỏ mọi thay đổi. */
  reset: () => void;
  /** Người khác vừa lưu: gộp vào bản đang sửa. true: gộp xong; false: có dòng cả hai cùng sửa, chờ chọn. */
  merge: (theirs: Snapshot<T>) => boolean;
  conflicts: readonly Conflict<T>[];
  resolve: (picks: Picks) => void;
  /** Chưa chọn: bản đang sửa giữ nguyên, lần lưu sau hỏi lại. */
  cancelMerge: () => void;
}

export function useListDraft<T extends { id: string }>(
  server: Snapshot<T> | undefined,
  same: (a: T, b: T) => boolean,
): ListDraft<T> {
  const [draft, setDraft] = useState<Draft<T> | null>(null);
  const [theirs, setTheirs] = useState<Snapshot<T> | null>(null);
  const put = (base: Snapshot<T>, items: readonly T[]) => {
    const unchanged =
      items.length === base.items.length &&
      items.every((x, i) => {
        const was = base.items[i];
        return was === x || (was?.id === x.id && same(was, x));
      });
    return unchanged ? null : { base, items };
  };
  const run = (next: Snapshot<T>, picks?: Picks) =>
    mergeConflict(draft?.base.items ?? [], draft?.items ?? [], next.items, same, picks);
  const finish = (next: Snapshot<T>, picks?: Picks) => {
    setDraft(put(next, run(next, picks).items));
    setTheirs(null);
  };
  return {
    items: draft?.items ?? server?.items ?? [],
    revision: draft?.base.revision ?? server?.revision ?? 0,
    dirty: draft !== null,
    change: (fn) => {
      setDraft((d) => {
        const from = d ?? (server === undefined ? null : { base: server, items: server.items });
        return from === null ? null : put(from.base, fn(from.items));
      });
    },
    reset: () => {
      setDraft(null);
      setTheirs(null);
    },
    merge: (next) => {
      if (draft === null) return true;
      if (run(next).conflicts.length > 0) {
        setTheirs(next);
        return false;
      }
      finish(next);
      return true;
    },
    conflicts: theirs === null ? [] : run(theirs).conflicts,
    resolve: (picks) => {
      if (theirs !== null) finish(theirs, picks);
    },
    cancelMerge: () => {
      setTheirs(null);
    },
  };
}
