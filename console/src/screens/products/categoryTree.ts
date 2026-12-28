// Luật của màn Danh mục: dựng cây từ parentId, chọn cha, gói gửi đi, câu báo khi chưa xóa được.
import type { Category, UpdateCategoryRequest } from "../../api";
import { formatCount } from "../../shared/khung";
import { foldText } from "../../shared/foldText";

export const MAX_LEVEL = 3;

/** Một dòng của cây: cấp tính từ 1, path là "Cha > Con". */
export type TreeRow<T extends Category = Category> = T & { level: number; path: string };

/** Danh sách phẳng theo thứ tự cây (con ngay sau cha, xếp theo Thứ tự rồi tên). Cha không có trong rows: đứng ở gốc. */
export function buildTree<T extends Category>(rows: readonly T[]): TreeRow<T>[] {
  const known = new Set(rows.map((r) => r.id));
  const byParent = new Map<string, T[]>();
  for (const r of rows) {
    const key = r.parentId !== undefined && known.has(r.parentId) ? r.parentId : "";
    byParent.set(key, [...(byParent.get(key) ?? []), r]);
  }
  const out: TreeRow<T>[] = [];
  const walk = (parent: string, level: number, prefix: string) => {
    const kids = [...(byParent.get(parent) ?? [])].sort(
      (a, b) => a.position - b.position || a.name.localeCompare(b.name, "vi"),
    );
    for (const c of kids) {
      const path = prefix === "" ? c.name : `${prefix} > ${c.name}`;
      out.push({ ...c, level, path });
      walk(c.id, level + 1, path);
    }
  };
  walk("", 1, "");
  return out;
}

/** Danh mục đang dùng (chưa bị xóa), theo cây. */
export const activeTree = <T extends Category>(rows: readonly T[]) =>
  buildTree(rows.filter((r) => r.status === "active"));

/**
 * Danh mục chọn làm cha được cho `id` ("": danh mục mới): bỏ chính nó, mọi con cháu, và chỗ làm cả cây con quá ba cấp
 * (máy chủ chặn).
 */
export function parentChoices(rows: readonly Category[], id: string): TreeRow[] {
  const tree = activeTree(rows);
  const at = tree.findIndex((r) => r.id === id);
  const self = tree[at];
  const own = new Set<string>();
  let height = 1;
  if (self !== undefined) {
    own.add(self.id);
    // Con cháu là đoạn liền sau nó có cấp sâu hơn.
    for (const r of tree.slice(at + 1)) {
      if (r.level <= self.level) break;
      own.add(r.id);
      height = Math.max(height, r.level - self.level + 1);
    }
  }
  return tree.filter((r) => !own.has(r.id) && r.level + height <= MAX_LEVEL);
}

/** Lọc Tên, Mã (không kể hoa thường, dấu); giữ cả cha của dòng khớp để còn thấy cây. */
export function filterTree<T extends Category>(tree: readonly TreeRow<T>[], name: string, code: string): TreeRow<T>[] {
  const wantName = foldText(name);
  const wantCode = foldText(code);
  if (wantName === "" && wantCode === "") return [...tree];
  const byId = new Map(tree.map((r) => [r.id, r]));
  const keep = new Set<string>();
  for (const r of tree) {
    if (!foldText(r.name).includes(wantName) || !foldText(r.slug).includes(wantCode)) continue;
    for (let at: TreeRow<T> | undefined = r; at !== undefined; at = byId.get(at.parentId ?? "")) keep.add(at.id);
  }
  return tree.filter((r) => keep.has(r.id));
}

export interface CategoryDraft {
  name: string;
  slug: string;
  /** "": danh mục gốc. */
  parentId: string;
  position: string;
}

export const draftOf = (c: Category | undefined, parentId = ""): CategoryDraft => ({
  name: c?.name ?? "",
  slug: c?.slug ?? "",
  parentId: c?.parentId ?? parentId,
  position: c === undefined ? "" : String(c.position),
});

/** Máy chủ tự đưa Mã về chữ thường. */
export const cleanSlug = (s: string) => s.trim().toLowerCase();

export function draftErrors(d: CategoryDraft): Partial<Record<keyof CategoryDraft, string>> {
  const slug = cleanSlug(d.slug);
  return {
    ...(d.name.trim() === "" ? { name: "Nhập tên danh mục" } : {}),
    ...(slug === ""
      ? { slug: "Nhập mã danh mục" }
      : /^[a-z0-9-]{1,80}$/u.test(slug)
        ? {}
        : { slug: "Mã chỉ gồm chữ không dấu, số và gạch nối" }),
    ...(/^\d{0,9}$/u.test(d.position.trim()) ? {} : { position: "Thứ tự là số từ 0" }),
  };
}

/** Chỉ gửi trường người dùng đổi; bỏ cha (lên gốc) gửi parentId null. */
export function categoryPatch(base: Category, d: CategoryDraft): UpdateCategoryRequest {
  const name = d.name.trim();
  const slug = cleanSlug(d.slug);
  const position = Number(d.position.trim());
  return {
    version: base.version,
    ...(name === base.name ? {} : { name }),
    ...(slug === base.slug ? {} : { slug }),
    ...(position === base.position ? {} : { position }),
    ...(d.parentId === (base.parentId ?? "") ? {} : { parentId: d.parentId === "" ? null : d.parentId }),
  };
}

/**
 * Máy chủ báo already_exists chung cho Mã và tên cùng cha: tìm xem trùng ô nào. Danh mục đã xóa vẫn giữ mã và tên.
 */
export function takenField(
  rows: readonly Category[],
  d: CategoryDraft,
  id: string,
): { field: "slug" | "name"; text: string } {
  const others = rows.filter((r) => r.id !== id);
  const gone = (r: Category) => (r.status === "archived" ? " (ở danh mục đã xóa)" : "");
  const bySlug = others.find((r) => r.slug === cleanSlug(d.slug));
  if (bySlug !== undefined) return { field: "slug", text: `Mã này đã có${gone(bySlug)}` };
  const byName = others.find((r) => (r.parentId ?? "") === d.parentId && r.name === d.name.trim());
  if (byName !== undefined) return { field: "name", text: `Đã có tên này trong cùng danh mục cha${gone(byName)}` };
  return { field: "slug", text: "Đã có danh mục cùng mã hoặc cùng tên" };
}

/** category_in_use: còn bao nhiêu sản phẩm, danh mục con; số 0 không nhắc. Máy chủ không gửi số: undefined. */
export function inUseText(details: Readonly<Record<string, unknown>>): string | undefined {
  const parts = (
    [
      ["products", "sản phẩm"],
      ["children", "danh mục con"],
    ] as const
  ).flatMap(([key, noun]) => {
    const n = details[key];
    return typeof n === "number" && n > 0 ? [`${formatCount(n)} ${noun}`] : [];
  });
  return parts.length === 0 ? undefined : `Danh mục còn ${parts.join(" và ")}, chưa xóa được`;
}
