// Phần tính của tab Phân quyền một người: ô tích cả cụm, chép quyền nhóm, lưu rỗng. Chỉ dòng chức năng đã làm được tích.
import { canTick } from "./matrixRules";
import type { PermissionMatrixRow as FnRow } from "../../api";

export type Tri = "on" | "off" | "mixed";

/** Dòng module, nhóm chức năng → các dòng tích được nằm trong nó. Cụm không có dòng nào thì không có mặt. */
export function groupLeaves(rows: readonly FnRow[]): ReadonlyMap<string, readonly string[]> {
  const parent = new Map(rows.map((r) => [r.id, r.parentId]));
  const out = new Map<string, string[]>();
  for (const row of rows.filter(canTick)) {
    for (let up = row.parentId; up !== null; up = parent.get(up) ?? null) {
      const list = out.get(up);
      if (list === undefined) out.set(up, [row.id]);
      else list.push(row.id);
    }
  }
  return out;
}

export function stateOf(ticked: ReadonlySet<string>, ids: readonly string[]): Tri {
  const n = ids.filter((id) => ticked.has(id)).length;
  return n === 0 ? "off" : n === ids.length ? "on" : "mixed";
}

export function setMany(ticked: ReadonlySet<string>, ids: readonly string[], on: boolean): ReadonlySet<string> {
  const next = new Set(ticked);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** Bản đang sửa giống hệt quyền nhóm (chưa gửi gì). */
export function copyFromRole(role: readonly string[], rows: readonly FnRow[]): ReadonlySet<string> {
  const has = new Set(role);
  return new Set(rows.filter((r) => canTick(r) && has.has(r.id)).map((r) => r.id));
}

export const sameTicks = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((id) => b.has(id));

export const needsEmptyConfirm = (ticked: ReadonlySet<string>) => ticked.size === 0;
