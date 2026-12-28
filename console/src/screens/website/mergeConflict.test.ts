import { describe, expect, it } from "vitest";
import { mergeConflict } from "./mergeConflict";

interface Row {
  id: string;
  title: string;
}
const row = (id: string, title = id): Row => ({ id, title });
const same = (a: Row, b: Row) => a.title === b.title;
const [A, B, C, D] = [row("a"), row("b"), row("c"), row("d")];
const base = [A, B, C];

describe("mergeConflict: người khác lưu trong lúc mình đang sửa", () => {
  it("người khác thêm D, mình sửa A → giữ cả hai", () => {
    const r = mergeConflict(base, [row("a", "A mới"), B, C], [A, B, C, D], same);
    expect(r).toEqual({ items: [row("a", "A mới"), B, C, D], conflicts: [] });
  });

  it("hai người cùng sửa A → hỏi, chưa chọn thì vẫn giữ bản của mình", () => {
    const mine = row("a", "của mình");
    const theirs = row("a", "của họ");
    const r = mergeConflict(base, [mine, B, C], [theirs, B, C], same);
    expect(r.conflicts).toEqual([{ id: "a", mine, theirs }]);
    expect(r.items[0]).toEqual(mine);
    expect(mergeConflict(base, [mine, B, C], [theirs, B, C], same, { a: "theirs" })).toEqual({
      items: [theirs, B, C],
      conflicts: [],
    });
    expect(mergeConflict(base, [mine, B, C], [theirs, B, C], same, { a: "mine" })).toEqual({
      items: [mine, B, C],
      conflicts: [],
    });
  });

  it("cùng sửa A giống hệt nhau → không hỏi", () => {
    const x = row("a", "như nhau");
    expect(mergeConflict(base, [x, B, C], [x, B, C], same).conflicts).toEqual([]);
  });

  it("người khác xóa dòng mình đang sửa → hỏi; chọn bản của họ là xóa, chọn của mình là giữ", () => {
    const mine = row("b", "đang sửa");
    const r = mergeConflict(base, [A, mine, C], [A, C], same);
    expect(r.conflicts).toEqual([{ id: "b", mine, theirs: undefined }]);
    expect(mergeConflict(base, [A, mine, C], [A, C], same, { b: "theirs" }).items).toEqual([A, C]);
    expect(mergeConflict(base, [A, mine, C], [A, C], same, { b: "mine" }).items).toEqual([A, mine, C]);
  });

  it("mình xóa dòng người khác vừa sửa → hỏi", () => {
    const theirs = row("b", "họ sửa");
    const r = mergeConflict(base, [A, C], [A, theirs, C], same);
    expect(r.conflicts).toEqual([{ id: "b", mine: undefined, theirs }]);
    expect(mergeConflict(base, [A, C], [A, theirs, C], same, { b: "mine" }).items).toEqual([A, C]);
    expect(mergeConflict(base, [A, C], [A, theirs, C], same, { b: "theirs" }).items).toEqual([A, theirs, C]);
  });

  it("một bên xóa dòng bên kia không đụng → xóa, không hỏi", () => {
    expect(mergeConflict(base, base, [A, C], same)).toEqual({ items: [A, C], conflicts: [] });
    expect(mergeConflict(base, [A, C], base, same)).toEqual({ items: [A, C], conflicts: [] });
  });

  it("thứ tự: mình có đổi thì theo mình, không đổi thì theo người khác; dòng mới đứng sau dòng liền trước nó", () => {
    expect(mergeConflict(base, [C, A, B], [A, D, B, C], same).items).toEqual([C, A, D, B]);
    expect(mergeConflict(base, [A, D, B, C], [C, A, B], same).items).toEqual([C, A, D, B]);
    expect(mergeConflict(base, base, [D, A, B, C], same).items).toEqual([D, A, B, C]);
  });
});
