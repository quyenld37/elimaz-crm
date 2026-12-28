// Lưu là thay cả danh sách (banner, bộ phối). Người khác vừa lưu thì gộp ba bên theo mã: chỉ một bên đổi thì lấy bên
// đó; hai bên cùng đổi một dòng (kể cả một bên sửa, một bên xóa) thì phải hỏi, không tự chọn.
interface Row {
  id: string;
}
export interface Conflict<T> {
  id: string;
  /** undefined: bên đó đã xóa. */
  mine: T | undefined;
  theirs: T | undefined;
}
export type Picks = Readonly<Record<string, "mine" | "theirs">>;

/** Các dòng có sẵn từ đầu bị đổi chỗ so với nhau (thêm, xóa không tính). */
function moved(base: readonly Row[], list: readonly Row[]): boolean {
  const now = new Set(list.map((x) => x.id));
  const before = base.filter((x) => now.has(x.id)).map((x) => x.id);
  const had = new Set(before);
  return list.filter((x) => had.has(x.id)).some((x, i) => x.id !== before[i]);
}

export function mergeConflict<T extends Row>(
  base: readonly T[],
  mine: readonly T[],
  theirs: readonly T[],
  same: (a: T, b: T) => boolean,
  picks: Picks = {},
): { items: T[]; conflicts: Conflict<T>[] } {
  const [b, m, t] = [base, mine, theirs].map((xs) => new Map(xs.map((x) => [x.id, x])));
  const eq = (x: T | undefined, y: T | undefined) =>
    x === undefined || y === undefined ? x === y : x === y || same(x, y);
  const conflicts: Conflict<T>[] = [];
  const kept = new Map<string, T>();
  for (const id of new Set([...mine, ...theirs].map((x) => x.id))) {
    const [was, my, their] = [b?.get(id), m?.get(id), t?.get(id)];
    let value = my;
    if (eq(was, my)) value = their;
    else if (!eq(my, their) && !eq(was, their)) {
      const pick = picks[id];
      if (pick === undefined) conflicts.push({ id, mine: my, theirs: their });
      if (pick === "theirs") value = their;
    }
    if (value !== undefined) kept.set(id, value);
  }

  // Thứ tự theo bên có đổi chỗ; dòng chỉ bên kia có thì đứng ngay sau dòng liền trước nó.
  const [lead, other] = moved(base, mine) ? [mine, theirs] : [theirs, mine];
  const order = lead.map((x) => x.id);
  other.forEach((x, i) => {
    if (order.includes(x.id)) return;
    const before = other.slice(0, i).findLast((y) => order.includes(y.id));
    order.splice(before === undefined ? 0 : order.indexOf(before.id) + 1, 0, x.id);
  });
  return { items: order.flatMap((id) => kept.get(id) ?? []), conflicts };
}
