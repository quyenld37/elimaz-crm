// Phần tính của bảng Phân quyền nhóm. Màn giữ bản máy chủ đã xác nhận và danh sách ô đang chờ lưu; bảng đang vẽ là bản
// máy chủ cộng các ô đang chờ, nên một ô lỗi chỉ cần bỏ khỏi danh sách chờ là tự về như cũ.
import type { PermissionMatrix, PermissionMatrixRole as RoleColumn, PermissionMatrixRow as FnRow } from "../../api";
import { ApiError } from "../../app/errors";

export interface Tick {
  role: string;
  row: string;
  on: boolean;
}
export interface QueuedTick extends Tick {
  /** Thứ tự bấm; phân biệt hai lần bấm cùng một ô. */
  seq: number;
}

/** Dòng "Phân quyền nhân viên": quyền mở chính bảng này. */
export const GRANT_ROW = "doanh-nghiep/nhan-vien/phan-quyen-nhan-vien";

/** Bỏ ô này là tự khóa mình: phải hỏi lại trước khi gửi. */
export const locksOut = (t: Tick, myRole: string | undefined) => !t.on && t.row === GRANT_ROW && t.role === myRole;

/** Chỉ dòng chức năng đã làm mới tích được. */
export const canTick = (row: FnRow) => row.level === 3 && row.state === "ready";

export function withColumn(matrix: PermissionMatrix, column: RoleColumn): PermissionMatrix {
  return { ...matrix, roles: matrix.roles.map((r) => (r.key === column.key ? column : r)) };
}

export function applyTick(matrix: PermissionMatrix, { role, row, on }: Tick): PermissionMatrix {
  const column = matrix.roles.find((r) => r.key === role);
  const target = matrix.rows.find((r) => r.id === row);
  if (column === undefined || target === undefined || !canTick(target) || column.ticked.includes(row) === on) {
    return matrix;
  }
  const ticked = on ? [...column.ticked, row] : column.ticked.filter((id) => id !== row);
  return withColumn(matrix, { ...column, ticked });
}

export const shown = (matrix: PermissionMatrix, pending: readonly Tick[]) => pending.reduce(applyTick, matrix);

export const rollback = (pending: readonly QueuedTick[], seq: number) => pending.filter((t) => t.seq !== seq);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

const isColumn = (v: unknown): v is RoleColumn =>
  isRecord(v) &&
  typeof v.key === "string" &&
  typeof v.name === "string" &&
  typeof v.version === "number" &&
  typeof v.hasColumn === "boolean" &&
  Array.isArray(v.ticked) &&
  v.ticked.every((t) => typeof t === "string");

/** Bản mới của cột mà máy chủ gửi kèm 409 version_conflict của một ô tích; lỗi khác → undefined. */
export const conflictColumn = (e: unknown): RoleColumn | undefined =>
  e instanceof ApiError && e.code === "version_conflict" && isColumn(e.details.role) ? e.details.role : undefined;

/** Mỗi cụm một module, đứng đầu là dòng module. */
export function clustersOf(rows: readonly FnRow[]): FnRow[][] {
  const out: FnRow[][] = [];
  for (const row of rows) {
    if (row.level === 1 || out.length === 0) out.push([row]);
    else out.at(-1)?.push(row);
  }
  return out;
}
