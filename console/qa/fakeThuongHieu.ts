// Thương hiệu, khuyến mại, lịch sử sửa giả cho hồ sơ "thuong" của dev:gia. Luật theo máy chủ thật
// (internal/modules/catalog/brands.go).
// Thử ca lỗi: POST /api/v1/gia/san-pham {"che": "tai-th" | "loi-th" | "rong-th"}, {"thuongHieu": false} (chỉ xem);
// POST /api/v1/gia/san-pham/nguoi-khac {"code": "<mã thương hiệu>"} (lần lưu sau báo 409).
import type { AuditLog, Brand, ProductPromotion } from "../src/api/index.ts";
import { PRODUCTS, id, type Product } from "./fakeSanPhamList.ts";

type Obj = Record<string, unknown>;
type FakeBrand = Omit<Brand, "productCount">;

export const BRANDS: FakeBrand[] = [
  ["Elimaz", "ELZ", "Thương hiệu chính của shop", "active"],
  ["Elimaz Studio", "ELS", "", "active"],
  ["Thương hiệu cũ", "", "Ngừng dùng từ 2026", "hidden"],
].map(([name = "", code = "", note = "", status], i) => ({
  id: id(0x88, i),
  name,
  code,
  note,
  position: i,
  status: status === "hidden" ? "hidden" : "active",
  version: 1,
}));

// Hai phần ba sản phẩm có thương hiệu; một sản phẩm còn gắn thương hiệu đã ẩn.
for (const [n, p] of PRODUCTS.entries()) {
  if (n % 3 !== 2) p.brandId = id(0x88, n === 4 ? 2 : n % 3);
  if (n % 2 === 0) p.barcode = `20000000${String(n).padStart(5, "0")}`;
  if (n % 2 === 0) p.wholesalePrice = 150_000 + n * 1_000;
}

const brandOf = (b: FakeBrand): Brand => ({ ...b, productCount: PRODUCTS.filter((p) => p.brandId === b.id).length });
export const listBrandsFake = () =>
  [...BRANDS].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "vi")).map(brandOf);

export function touchBrand(code: unknown): void {
  for (const b of BRANDS) if (b.code !== "" && b.code === code) b.version++;
}

const err = (status: number, error: string, more: Obj = {}) => ({
  status,
  body: { error, request_id: "qa-7f3a2c", ...more },
});
const ok = (body: unknown, status = 200) => ({ status, body });
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const same = (a: string, b: string) => a !== "" && a.toLowerCase() === b.toLowerCase();

let seq = 0;
/** Các lệnh ghi của thương hiệu; undefined: đường khác. */
export function writeBrand(method: string, path: string, b: Obj) {
  const m = /^\/catalog\/brands(?:\/([^/]+)(\/delete)?)?$/u.exec(path);
  if (m === null) return undefined;
  const target = m[1];
  const old = BRANDS.find((x) => x.id === target);
  if (target !== undefined) {
    if (old === undefined) return err(404, "not_found");
    if (Number(b.version) !== old.version) return err(409, "version_conflict");
    if (m[2] === "/delete" || method === "DELETE") {
      const products = brandOf(old).productCount;
      if (products > 0) return err(409, "brand_in_use", { products });
      BRANDS.splice(BRANDS.indexOf(old), 1);
      return ok(null, 204);
    }
  }
  const body: Omit<FakeBrand, "id" | "version"> = {
    name: str(b.name),
    code: str(b.code),
    note: str(b.note),
    position: Number(b.position ?? 0),
    status: b.status === "hidden" ? "hidden" : "active",
  };
  if (BRANDS.some((x) => x !== old && (same(x.name, body.name) || same(x.code, body.code))))
    return err(409, "already_exists");
  if (old !== undefined) return ok(brandOf(Object.assign(old, body, { version: old.version + 1 })));
  const made = { ...body, id: id(0x88, 100 + ++seq), version: 1 };
  BRANDS.push(made);
  return ok(brandOf(made), 201);
}

const day = (n: number) => new Date(Date.UTC(2027, 0, 2) + n * 86_400_000).toISOString();

export function promotionsOf(p: Product): ProductPromotion[] {
  if (PRODUCTS.indexOf(p) % 3 === 2) return [];
  return [
    {
      kind: "flash",
      id: id(0x89, 1),
      name: "Flash sale cuối tuần",
      status: "scheduled",
      startsAt: day(3),
      endsAt: day(4),
      salePrice: 149_000,
    },
    {
      kind: "campaign",
      id: id(0x89, 2),
      name: "Giảm giá đầu năm",
      status: "active",
      startsAt: day(-1),
      endsAt: day(10),
      percent: 20,
    },
    {
      kind: "campaign",
      id: id(0x89, 3),
      name: "Giáng sinh",
      status: "ended",
      startsAt: day(-12),
      endsAt: day(-7),
      percent: 15,
    },
  ];
}

export function historyOf(p: Product): AuditLog[] {
  if (PRODUCTS.indexOf(p) % 3 === 2) return [];
  const row = (n: number, action: string, changedFields: string[], variant?: string): AuditLog => ({
    id: id(0x8a, n),
    actorType: "staff",
    actorName: n % 2 === 0 ? "Quyên" : "Trần Thị Bích Ngọc",
    action,
    entityType: variant === undefined ? "catalog.product" : "catalog.variant",
    entityId: variant ?? p.id,
    changedFields,
    createdAt: day(-n),
  });
  return [
    row(1, "catalog.product.update", ["name", "brandId", "wholesalePrice", "version"]),
    row(2, "catalog.variant.update", ["price", "costPrice", "version"], p.variants[0]?.id),
    row(3, "catalog.image.attach", ["imageId", "fileId", "color", "position"]),
    row(9, "catalog.product.create", ["code", "name", "status"]),
  ];
}
