import { describe, expect, it } from "vitest";
import { copyFromRole, groupLeaves, needsEmptyConfirm, sameTicks, setMany, stateOf } from "./ownRules";
import type { PermissionMatrixRow as FnRow } from "../../api";

const row = (id: string, parentId: string | null, level: FnRow["level"], state: FnRow["state"] = "ready"): FnRow => ({
  id,
  parentId,
  level,
  name: id,
  state,
});
const rows = [
  row("m", null, 1),
  row("g", "m", 2),
  row("a", "g", 3),
  row("b", "g", 3),
  row("khoa", "g", 3, "locked"),
  row("cho", "g", 3, "waiting"),
  row("h", "m", 2),
  row("c", "h", 3),
  row("n", null, 1),
  row("x", "n", 3, "locked"),
];
const leaves = groupLeaves(rows);

describe("tích cả cụm", () => {
  it("dòng module, nhóm gồm mọi dòng con ready, không gồm dòng khóa, chờ; cụm toàn khóa không có ô", () => {
    expect(leaves.get("m")).toEqual(["a", "b", "c"]);
    expect(leaves.get("g")).toEqual(["a", "b"]);
    expect(leaves.has("n")).toBe(false);
  });
  it("tích module: mọi dòng con ready được tích; bỏ một dòng con: cha lưng chừng", () => {
    const all = setMany(new Set(), leaves.get("m") ?? [], true);
    expect([...all]).toEqual(["a", "b", "c"]);
    expect(stateOf(all, leaves.get("m") ?? [])).toBe("on");
    const less = setMany(all, ["b"], false);
    expect(stateOf(less, leaves.get("m") ?? [])).toBe("mixed");
    expect(stateOf(less, leaves.get("g") ?? [])).toBe("mixed");
    expect(stateOf(less, leaves.get("h") ?? [])).toBe("on");
    expect(stateOf(setMany(less, leaves.get("m") ?? [], false), leaves.get("m") ?? [])).toBe("off");
    // Bản cũ không đổi.
    expect([...all]).toEqual(["a", "b", "c"]);
  });
});

it("lưu khi chưa tích ô nào thì phải hỏi", () => {
  expect(needsEmptyConfirm(new Set())).toBe(true);
  expect(needsEmptyConfirm(new Set(["a"]))).toBe(false);
});

it("copyFromRole chỉ ra bản đang sửa: lấy dòng ready của nhóm, không đụng danh sách của nhóm", () => {
  const role = ["a", "khoa", "cho", "c", "la"];
  expect([...copyFromRole(role, rows)]).toEqual(["a", "c"]);
  expect(role).toEqual(["a", "khoa", "cho", "c", "la"]);
});

it("sameTicks không kể thứ tự", () => {
  expect(sameTicks(new Set(["a", "b"]), new Set(["b", "a"]))).toBe(true);
  expect(sameTicks(new Set(["a"]), new Set(["a", "b"]))).toBe(false);
});
