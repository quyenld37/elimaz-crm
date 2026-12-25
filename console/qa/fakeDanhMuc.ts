// Danh mục giả cho hồ sơ "thuong" của dev:gia: ba cấp, tên dài, một danh mục đã cất. Luật chặn theo máy chủ thật
// (internal/modules/catalog/classification.go). Thử ca lỗi: POST /api/v1/gia/san-pham {"che": "tai-dm" | "loi-dm" |
// "rong-dm"}, {"sua": false} (chỉ xem), {"loi": "danh-muc"} (mất kết nối khi lưu);
// POST /api/v1/gia/san-pham/nguoi-khac {"code": "<mã danh mục>"} (lần lưu sau báo 409).
type Obj = Record<string, unknown>;

export interface FakeCategory {
  id: string;
  parentId?: string;
  name: string;
  slug: string;
  depth: number;
  position: number;
  status: "active" | "archived";
  version: number;
}

const cid = (i: number) => `0195f3b2-0000-7000-8000-61${i.toString(16).padStart(10, "0")}`;
const LONG = "Đầm công sở cổ vuông tay lỡ dáng dài qua gối chất lụa Hàn mềm không nhăn bản giới hạn mùa hè";

/** Bảy dòng đầu giữ thứ tự cũ: sản phẩm giả gắn vào dòng 1 đến 6. */
export const CATEGORIES: FakeCategory[] = (
  [
    ["Áo", "ao", undefined],
    ["Áo sơ mi", "ao-so-mi", 0],
    ["Áo thun", "ao-thun", 0],
    ["Áo khoác", "ao-khoac", 0],
    ["Quần", "quan", undefined],
    ["Váy, đầm", "vay-dam", undefined],
    ["Chân váy", "chan-vay", 5],
    ["Sơ mi dài tay", "so-mi-dai-tay", 1],
    [LONG, "dam-cong-so-co-vuong-tay-lo-dang-dai-qua-goi-chat-lua-han-mem-khong-nhan", 6],
    ["Phụ kiện", "phu-kien", undefined],
    ["Đồ cũ đã xóa", "do-cu", undefined],
  ] as const
).map(([name, slug, parent], i) => ({
  id: cid(i),
  ...(parent === undefined ? {} : { parentId: cid(parent) }),
  name,
  slug,
  depth: parent === undefined ? 1 : parent === 1 || parent === 6 ? 3 : 2,
  position: i,
  status: i === 10 ? "archived" : "active",
  version: 1,
}));

let seq = 100;

const err = (status: number, error: string, more: Obj = {}) => ({
  status,
  body: { error, request_id: "qa-7f3a2c", ...more },
});
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Danh mục và mọi con cháu. */
export function subtree(id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const c of CATEGORIES) {
      if (!out.has(c.id) && c.parentId !== undefined && out.has(c.parentId)) {
        out.add(c.id);
        grew = true;
      }
    }
  }
  return out;
}

export const listFake = (productCategories: readonly string[]) =>
  CATEGORIES.map((c) => ({ ...c, productCount: productCategories.filter((id) => id === c.id).length }));

const levelOf = (c: FakeCategory): number => {
  const parent = CATEGORIES.find((x) => x.id === c.parentId);
  return parent === undefined ? 1 : levelOf(parent) + 1;
};
const heightOf = (id: string) => {
  const self = CATEGORIES.find((c) => c.id === id);
  return self === undefined
    ? 1
    : Math.max(...CATEGORIES.filter((c) => subtree(id).has(c.id)).map(levelOf)) - levelOf(self) + 1;
};

function refuse(next: FakeCategory) {
  const others = CATEGORIES.filter((c) => c.id !== next.id);
  if (others.some((c) => c.slug === next.slug || (c.parentId === next.parentId && c.name === next.name))) {
    return err(409, "already_exists");
  }
  if (next.parentId === undefined) return undefined;
  const parent = CATEGORIES.find((c) => c.id === next.parentId);
  if (parent?.status !== "active") return err(404, "not_found");
  if (subtree(next.id).has(parent.id)) return err(422, "category_cycle");
  return levelOf(parent) + heightOf(next.id) > 3 ? err(422, "category_too_deep") : undefined;
}

/** Ba lệnh ghi của danh mục; undefined: đường khác. */
export function writeCategory(method: string, path: string, b: Obj, productCategories: readonly string[]) {
  if (path === "/catalog/categories" && method === "POST") {
    const next: FakeCategory = {
      id: cid(++seq),
      ...(typeof b.parentId === "string" ? { parentId: b.parentId } : {}),
      name: str(b.name),
      slug: str(b.slug).toLowerCase(),
      depth: 1,
      position: Number(b.position ?? 0),
      status: "active",
      version: 1,
    };
    const no = refuse(next);
    if (no !== undefined) return no;
    next.depth = levelOf(next);
    CATEGORIES.push(next);
    return { status: 201, body: next };
  }
  const m = /^\/catalog\/categories\/([^/]+)(\/archive)?$/u.exec(path);
  if (m === null) return undefined;
  const at = CATEGORIES.findIndex((c) => c.id === m[1]);
  const before = CATEGORIES[at];
  if (before === undefined) return err(404, "not_found");
  if (Number(b.version) !== before.version) return err(409, "version_conflict");
  const next: FakeCategory = { ...before, version: before.version + 1 };
  if (m[2] === undefined) {
    if (typeof b.name === "string") next.name = b.name;
    if (typeof b.slug === "string") next.slug = b.slug.toLowerCase();
    if (typeof b.position === "number") next.position = b.position;
    if (typeof b.parentId === "string") next.parentId = b.parentId;
    if (b.parentId === null) delete next.parentId;
    const no = refuse(next);
    if (no !== undefined) return no;
  } else {
    const products = productCategories.filter((id) => id === before.id).length;
    const children = CATEGORIES.filter((c) => c.parentId === before.id && c.status === "active").length;
    if (products > 0 || children > 0) return err(409, "category_in_use", { products, children });
    next.status = "archived";
  }
  CATEGORIES[at] = next;
  next.depth = levelOf(next);
  return { status: 200, body: next };
}
