// API giả của tab Phân quyền nhóm, theo luật PQ-4: một dòng một lần, version theo nhóm, 409, 422 function_locked,
// 403 grant_exceeds_actor.
import type { PermissionMatrix, PermissionMatrixRole } from "../src/api/index.ts";
import { SEED_ROWS } from "./matrixData.ts";
import { defaultTicks, groupOf, groups, permissionsOf, type GroupState } from "./quyenGia.ts";
import { accountPerms, type Account } from "./taiKhoanGia.ts";

interface Answer {
  status: number;
  body: unknown;
}
const ok = (body: unknown): Answer => ({ status: 200, body });
const fail = (status: number, error: string): Answer => ({ status, body: { error, request_id: "gia-pq-1" } });

const columnOf = (g: GroupState): PermissionMatrixRole => ({
  key: g.key,
  name: g.name,
  version: g.version,
  ticked: [...g.ticked],
  hasColumn: g.hasColumn,
});

const matrix = (): PermissionMatrix => ({
  rows: SEED_ROWS.map(({ id, parentId, level, name, state }) => ({ id, parentId, level, name, state })),
  roles: groups.map(columnOf),
});

const SEEN = new Map<string, Answer>();

/** Trả lời giả cho bảng tích; undefined: đường khác. */
export function phanQuyenGia(
  method: string,
  url: URL,
  body: Record<string, unknown>,
  idem: string | undefined,
  account: Account,
): Answer | undefined {
  const path = url.pathname.replace("/api/v1/identity", "");
  const one = method === "PUT" ? /^\/roles\/([^/]+)\/functions\/([^/]+)$/u.exec(path) : null;
  const read = method === "GET" && path === "/permission-matrix";
  const reset = method === "POST" && path === "/permission-matrix/reset";
  if (!read && !reset && one === null) return undefined;
  const actor = accountPerms(account, []);
  if (!actor.includes("identity.roles.manage")) return fail(403, "forbidden");
  if (read) return ok(matrix());

  const seen = idem === undefined ? undefined : SEEN.get(idem);
  if (seen !== undefined) return seen;
  const answer = one === null ? resetAll() : set(decodeURIComponent(one[1] ?? ""), decodeURIComponent(one[2] ?? ""));
  if (idem !== undefined) SEEN.set(idem, structuredClone(answer));
  return answer;

  function resetAll(): Answer {
    for (const g of groups) {
      g.ticked = defaultTicks(g.key);
      g.version += 1;
    }
    return ok(matrix());
  }

  function set(roleKey: string, rowId: string): Answer {
    const g = groupOf(roleKey);
    const row = SEED_ROWS.find((r) => r.id === rowId);
    if (g === undefined || row === undefined) return fail(404, "not_found");
    if (row.level !== 3 || row.state !== "ready") return fail(422, "function_locked");
    if (body.version !== g.version) {
      return { status: 409, body: { error: "version_conflict", request_id: "gia-pq-1", role: columnOf(g) } };
    }
    const on = body.on === true;
    if (on && !permissionsOf(new Set([rowId])).every((p) => actor.includes(p))) {
      return fail(403, "grant_exceeds_actor");
    }
    if (on) g.ticked.add(rowId);
    else g.ticked.delete(rowId);
    g.version += 1;
    return ok(columnOf(g));
  }
}
