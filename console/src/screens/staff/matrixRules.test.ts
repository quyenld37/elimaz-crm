import { describe, expect, it } from "vitest";
import { applyTick, canTick, clustersOf, rollback, shown, withColumn, type QueuedTick } from "./matrixRules";
import type { PermissionMatrix, PermissionMatrixRow as FnRow } from "../../api";

const row = (id: string, level: FnRow["level"], state: FnRow["state"] = "ready"): FnRow => ({
  id,
  parentId: null,
  level,
  name: id,
  state,
});
const matrix: PermissionMatrix = {
  rows: [row("m", 1), row("a", 3), row("b", 3), row("cho", 3, "waiting"), row("khoa", 3, "locked"), row("n", 1)],
  roles: [
    { key: "kho", name: "Thủ kho", version: 1, ticked: ["a"], hasColumn: true },
    { key: "ban", name: "Bán hàng", version: 3, ticked: [], hasColumn: true },
  ],
};
const tick = (seq: number, role: string, id: string, on: boolean): QueuedTick => ({ seq, role, row: id, on });
const ticked = (m: PermissionMatrix) => m.roles.map((r) => r.ticked);

describe("applyTick", () => {
  it("đổi đúng một ô, cột khác giữ nguyên đối tượng cũ", () => {
    const next = applyTick(matrix, tick(1, "ban", "b", true));
    expect(ticked(next)).toEqual([["a"], ["b"]]);
    expect(next.roles[0]).toBe(matrix.roles[0]);
    expect(next.rows).toBe(matrix.rows);
    expect(ticked(applyTick(matrix, tick(1, "kho", "a", false)))).toEqual([[], []]);
    expect(ticked(applyTick(matrix, tick(1, "kho", "a", true)))).toEqual([["a"], []]);
  });
  it("dòng chờ máy chủ, dòng khóa, dòng tiêu đề không tích được", () => {
    for (const id of ["cho", "khoa", "m", "la"]) expect(applyTick(matrix, tick(1, "kho", id, true))).toBe(matrix);
    expect(matrix.rows.filter(canTick).map((r) => r.id)).toEqual(["a", "b"]);
  });
});

it("rollback: một ô lỗi chỉ trả ô đó, các ô đang chờ khác giữ nguyên", () => {
  const pending = [tick(1, "ban", "a", true), tick(2, "ban", "b", true), tick(3, "kho", "a", false)];
  expect(ticked(shown(matrix, pending))).toEqual([[], ["a", "b"]]);
  expect(ticked(shown(matrix, rollback(pending, 2)))).toEqual([[], ["a"]]);
  // Tích rồi bỏ tích cùng một ô: lệnh đầu lỗi thì ô theo lệnh sau.
  const twice = [tick(1, "ban", "a", true), tick(2, "ban", "a", false)];
  expect(ticked(shown(matrix, rollback(twice, 1)))).toEqual([["a"], []]);
});

it("409: cột nhận bản mới của máy chủ, các cột khác giữ nguyên", () => {
  const column = { key: "kho", name: "Thủ kho", version: 9, ticked: ["b"], hasColumn: true };
  const next = withColumn(matrix, column);
  expect(next.roles[0]).toEqual(column);
  expect(next.roles[1]).toBe(matrix.roles[1]);
});

it("clustersOf chia dòng theo module", () => {
  expect(clustersOf(matrix.rows).map((c) => c.map((r) => r.id))).toEqual([["m", "a", "b", "cho", "khoa"], ["n"]]);
});
