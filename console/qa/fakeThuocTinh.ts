// Thuộc tính giả cho hồ sơ "thuong" của dev:gia: Màu sắc 88 giá trị, Form dáng là thuộc tính bắt buộc khi lên kệ, Kiểu
// cổ áo chưa sản phẩm nào dùng. Luật theo máy chủ thật (internal/modules/catalog/attribute_edit.go của SP-4).
// Thử ca lỗi: POST /api/v1/gia/san-pham {"che": "tai-tt" | "loi-tt" | "rong-tt"}, {"sua": false} (chỉ xem),
// {"loi": "thuoc-tinh"} (mất kết nối khi lưu);
// POST /api/v1/gia/san-pham/nguoi-khac {"code": "<mã thuộc tính hoặc tên giá trị>"} (lần lưu sau báo 409).
import type { Attribute, AttributeValue } from "../src/api/index.ts";
import { findValue } from "../src/screens/products/saveSteps.ts";
import { PRODUCTS, id } from "./fakeSanPhamList.ts";

type Obj = Record<string, unknown>;

interface FakeValue {
  id: string;
  attributeId: string;
  value: string;
  position: number;
  version: number;
}
interface FakeAttribute {
  id: string;
  code: string;
  name: string;
  position: number;
  version: number;
  requiredForShelf?: true;
  values: FakeValue[];
}

const BASE =
  "Đen,Trắng,Be,Xanh,Đỏ,Hồng,Vàng,Nâu,Xám,Tím,Cam,Rêu,Kem,Ghi,Xanh than,Xanh ngọc,Đỏ đô,Hồng phấn,Vàng bơ,Nâu tây,Be sữa,Trắng ngà,Xanh bơ,Xanh baby,Cam đất,Tím khoai môn,Đỏ cherry,Kẻ caro xanh trắng,Hoa nhí nền đen,Xanh rêu đậm pha ánh kim tuyến";
const colors = () => {
  const out = BASE.split(",");
  for (const tone of ["đậm", "nhạt", "pastel"]) {
    for (const c of BASE.split(",").slice(0, 24)) out.push(`${c} ${tone}`);
  }
  return out.slice(0, 88);
};

let seq = 0;
export const ATTRIBUTES: FakeAttribute[] = (
  [
    ["color", "Màu sắc", colors().join(",")],
    ["size", "Kích thước", "S,M,L,XL,XXL"],
    ["chat-lieu", "Chất liệu vải", "Linen,Cotton,Lụa,Satin,Thô boi,Dạ tweed"],
    ["form-dang", "Form dáng", "Suông,Ôm,Rộng,Chữ A"],
    ["co-ao", "Kiểu cổ áo", "Cổ đức,Cổ tròn,Cổ vuông,Cổ V"],
  ] as const
).map(([code, name, values], a) => ({
  id: id(0x80, a),
  code,
  name,
  position: a,
  version: 1,
  ...(code === "form-dang" ? { requiredForShelf: true as const } : {}),
  values: values
    .split(",")
    .map((value, i) => ({ id: id(0x81, a * 1000 + i), attributeId: id(0x80, a), value, position: i, version: 1 })),
}));

// Vài sản phẩm gắn chất liệu, để xóa bị chặn.
for (const [n, p] of PRODUCTS.slice(0, 7).entries()) p.attributeValueIds = [id(0x81, 2000 + (n % 2))];

function usedBy(a: FakeAttribute, v: FakeValue): string[] {
  return PRODUCTS.filter(
    (p) =>
      p.attributeValueIds?.includes(v.id) === true ||
      (a.code === "color" && p.variants.some((x) => x.color === v.value)) ||
      (a.code === "size" && p.variants.some((x) => x.size === v.value)),
  ).map((p) => p.id);
}
const usedCount = (a: FakeAttribute, values: readonly FakeValue[]) => new Set(values.flatMap((v) => usedBy(a, v))).size;

const valueOf = (a: FakeAttribute, v: FakeValue): AttributeValue => ({ ...v, productCount: usedCount(a, [v]) });
const attributeOf = (a: FakeAttribute): Attribute => ({
  id: a.id,
  code: a.code,
  name: a.name,
  position: a.position,
  version: a.version,
  productCount: usedCount(a, a.values),
  values: a.values.map((v) => valueOf(a, v)),
});

export const listAttributesFake = () => [...ATTRIBUTES].sort((a, b) => a.position - b.position).map(attributeOf);

export function touchAttribute(key: unknown): void {
  for (const a of ATTRIBUTES) {
    if (a.code === key) a.version++;
    for (const v of a.values) if (v.value === key) v.version++;
  }
}

export const err = (status: number, error: string, more: Obj = {}) => ({
  status,
  body: { error, request_id: "qa-7f3a2c", ...more },
});
export const ok = (body: unknown, status = 200) => ({ status, body });
export const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const nameTaken = (a: FakeAttribute, value: string, self = "") =>
  findValue(
    a.values.filter((v) => v.id !== self),
    value,
  ) !== null;

/** Các lệnh ghi của thuộc tính và giá trị; undefined: đường khác. */
export function writeAttribute(method: string, path: string, b: Obj) {
  if (path === "/catalog/attributes" && method === "POST") {
    const code = str(b.code).toLowerCase();
    if (ATTRIBUTES.some((a) => a.code === code)) return err(409, "already_exists");
    const a: FakeAttribute = {
      id: id(0x80, 100 + ++seq),
      code,
      name: str(b.name),
      position: Number(b.position ?? 0),
      version: 1,
      values: [],
    };
    ATTRIBUTES.push(a);
    return ok(attributeOf(a), 201);
  }
  let m = /^\/catalog\/attributes\/([^/]+)(\/values|\/delete)?$/u.exec(path);
  if (m !== null) {
    const target = m[1];
    const at = ATTRIBUTES.findIndex((x) => x.id === target);
    const a = ATTRIBUTES[at];
    if (a === undefined) return err(404, "not_found");
    if (m[2] === "/values") {
      const value = str(b.value);
      if (nameTaken(a, value)) return err(409, "already_exists");
      const v = { id: id(0x81, 900_000 + ++seq), attributeId: a.id, value, position: a.values.length, version: 1 };
      a.values.push(v);
      return ok(valueOf(a, v), 201);
    }
    if (Number(b.version) !== a.version) return err(409, "version_conflict");
    if (m[2] === "/delete") {
      if (a.code === "color" || a.code === "size" || a.requiredForShelf === true)
        return err(409, "attribute_protected");
      const products = usedCount(a, a.values);
      if (products > 0) return err(409, "attribute_in_use", { products });
      ATTRIBUTES.splice(at, 1);
      return { status: 204, body: null };
    }
    a.version++;
    if (typeof b.name === "string") a.name = str(b.name);
    if (typeof b.position === "number") a.position = b.position;
    return ok(attributeOf(a));
  }
  m = /^\/catalog\/attribute-values\/([^/]+)(\/delete)?$/u.exec(path);
  if (m === null) return undefined;
  const target = m[1];
  const a = ATTRIBUTES.find((x) => x.values.some((v) => v.id === target));
  const v = a?.values.find((x) => x.id === target);
  if (a === undefined || v === undefined) return err(404, "not_found");
  if (Number(b.version) !== v.version) return err(409, "version_conflict");
  if (m[2] === "/delete") {
    const products = usedCount(a, [v]);
    if (products > 0) return err(409, "attribute_in_use", { products });
    a.values.splice(a.values.indexOf(v), 1);
    return { status: 204, body: null };
  }
  const value = str(b.value);
  if (value !== "" && value !== v.value) {
    if (nameTaken(a, value, v.id)) return err(409, "already_exists");
    for (const p of PRODUCTS) {
      for (const x of p.variants) {
        if (a.code === "color" && x.color === v.value) x.color = value;
        if (a.code === "size" && x.size === v.value) x.size = value;
      }
      if (a.code === "color") for (const i of p.images ?? []) if (i.color === v.value) i.color = value;
    }
    v.value = value;
  }
  v.version++;
  return ok(valueOf(a, v));
}
