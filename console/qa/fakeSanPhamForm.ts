// API giả cho form thêm, sửa sản phẩm (hồ sơ "thuong" của dev:gia): ghi thật vào dữ liệu của fakeSanPhamList để lưu xong
// thấy ở danh sách. Thử ca lỗi (rồi bấm Lưu trên màn):
//   POST /api/v1/gia/san-pham {"loi": "tao" | "phan-loai" | "sua" | "con" | "anh" | "phieu" | "dong" | "ghi-so" | "danh-muc"}
//     bước đó mất kết nối tới khi gửi {} ; thêm "sau": true thì máy chủ làm xong rồi mới mất kết nối.
//   POST /api/v1/gia/san-pham/nguoi-khac {"code": "EA27.001"}  người khác vừa sửa (lần lưu sau báo 409).
//   GET  /api/v1/gia/san-pham/nhat-ky  các lệnh ghi đã nhận kèm Idempotency-Key.
import { CATEGORIES, writeCategory } from "./fakeDanhMuc.ts";
import { PRODUCTS, WAREHOUSES, id, stockOf, view, type Product, type Variant } from "./fakeSanPhamList.ts";

type Obj = Record<string, unknown>;
export interface FormReply {
  status: number;
  body: unknown;
  /** Không bao giờ trả lời. */
  hang?: true;
  /** Cắt kết nối, không trả lời. */
  drop?: true;
}

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : []);

let fail: { loi?: string; sau?: boolean } = {};
const log: { call: string; key: string }[] = [];
const replies = new Map<string, FormReply>();
let seq = 0;
const newId = (kind: number) => id(kind, ++seq);

const value = (a: number, v: string, i: number) => ({
  id: id(0x81, a * 1000 + i),
  attributeId: id(0x80, a),
  value: v,
  position: i,
});
const ATTRIBUTES = (
  [
    [
      "color",
      "Màu sắc",
      "Đen,Trắng,Be,Xanh,Đỏ,Hồng,Vàng,Nâu,Xám,Tím,Cam,Rêu,Kem,Ghi,Xanh than,Xanh ngọc,Đỏ đô,Hồng phấn,Vàng bơ,Nâu tây,Be sữa,Trắng ngà,Xanh bơ,Xanh baby",
    ],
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
  values: values.split(",").map((v, i) => value(a, v, i)),
}));
const TAGS = ["Hàng mới", "Bán chạy", "Hè 2027"].map((name, i) => ({ id: id(0x82, i), code: `n${String(i)}`, name }));
const SUPPLIERS: Obj[] = [];
const DOCS = new Map<string, { doc: Obj; lines: Obj[] }>();
const FILES = new Map<string, { bytes?: Buffer; type: string }>();

export const fileBytes = (fileId: string) => FILES.get(fileId);
export function putFile(fileId: string, bytes: Buffer): void {
  const f = FILES.get(fileId);
  if (f !== undefined) f.bytes = bytes;
}

const fileUrl = (fileId: string) => `/api/v1/gia/san-pham/anh/${fileId}`;
const fileInfo = (fileId: string) => ({
  id: fileId,
  purpose: "product_image",
  status: "ready",
  variants: [{ width: 160, format: "jpeg", url: fileUrl(fileId) }],
});

function variantOf(p: Product, v: Variant): Obj {
  return {
    id: v.id,
    productId: p.id,
    sku: v.sku,
    barcode: v.barcode,
    color: v.color,
    size: v.size,
    price: v.price,
    status: v.status,
    version: v.version ?? 1,
    ...(v.weightGrams === undefined ? {} : { weightGrams: v.weightGrams }),
    ...(view.gia === false || v.costPrice === undefined ? {} : { costPrice: v.costPrice }),
  };
}

/** Ảnh sẵn có của dữ liệu danh sách thành một ảnh của sản phẩm. */
function imagesOfProduct(p: Product) {
  p.images ??= p.photo === undefined || p.photo === "" ? [] : [{ id: newId(0x83), fileId: newId(0x84), url: p.photo }];
  return p.images;
}

function productOf(p: Product): Obj {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    description: "",
    article: [],
    articleHtml: "",
    status: p.status,
    version: p.version ?? 1,
    ...(p.measureCm === undefined ? {} : { measureCm: p.measureCm }),
    variants: p.variants.map((v) => variantOf(p, v)),
    images: imagesOfProduct(p).map((i, position) => ({
      id: i.id,
      fileId: i.fileId,
      position,
      status: "ready",
      variants: [{ width: 160, format: "jpeg", url: i.url }],
      ...(i.color === undefined ? {} : { color: i.color }),
    })),
  };
}

const classificationOf = (p: Product) => ({
  productId: p.id,
  version: p.version ?? 1,
  ...(p.categoryId === "" ? {} : { categoryId: p.categoryId }),
  attributeValueIds: p.attributeValueIds ?? [],
  tagIds: p.tagIds ?? [],
});

const err = (status: number, error: string): FormReply => ({ status, body: { error, request_id: "qa-7f3a2c" } });
const ok = (body: unknown, status = 200): FormReply => ({ status, body });

const taken = (b: Obj, self?: string): string | undefined => {
  const all = PRODUCTS.flatMap((p) => p.variants).filter((v) => v.id !== self);
  if (all.some((v) => v.sku.toUpperCase() === str(b.sku).toUpperCase() && str(b.sku) !== "")) return "sku_taken";
  if (str(b.barcode) !== "" && all.some((v) => v.barcode === str(b.barcode))) return "barcode_taken";
  return undefined;
};

function newVariant(b: Obj): Variant {
  seq++;
  return {
    id: id(0x62, 900_000 + seq),
    sku: str(b.sku).toUpperCase(),
    barcode: str(b.barcode) === "" ? `20${String(seq).padStart(10, "0")}` : str(b.barcode),
    color: str(b.color),
    size: str(b.size),
    price: Number(b.price),
    ...(typeof b.costPrice === "number" ? { costPrice: b.costPrice } : {}),
    status: "active",
    version: 1,
    at: [stockOf(0), stockOf(0)],
  };
}

/** Đổi sản phẩm phải đúng version đang có; đúng thì version tăng. */
function bump(p: Product, version: unknown): FormReply | undefined {
  if (Number(version) !== (p.version ?? 1)) return err(409, "version_conflict");
  p.version = (p.version ?? 1) + 1;
  p.updatedAt = new Date().toISOString();
  return undefined;
}

function touchPhoto(p: Product) {
  p.photo = p.images?.[0]?.url ?? "";
}

/** Bước để giả lỗi mạng theo đường ghi. */
function stepOf(method: string, path: string): string {
  if (path.startsWith("/catalog/categories")) return "danh-muc";
  if (path === "/catalog/products") return "tao";
  if (path.endsWith("/classification")) return "phan-loai";
  if (path.includes("/images")) return "anh";
  if (path.includes("/variants")) return "con";
  if (path === "/inventory/documents") return "phieu";
  if (path.endsWith("/lines")) return "dong";
  if (path.endsWith("/post")) return "ghi-so";
  return method === "PATCH" ? "sua" : "";
}

function write(method: string, path: string, b: Obj, query: URLSearchParams): FormReply | undefined {
  let m: RegExpExecArray | null;
  const category = writeCategory(
    method,
    path,
    b,
    PRODUCTS.map((p) => p.categoryId),
  );
  if (category !== undefined) return category;
  if (path === "/catalog/products" && method === "POST") {
    const code = str(b.code).toUpperCase();
    if (PRODUCTS.some((p) => p.code.toUpperCase() === code)) return err(409, "code_taken");
    for (const v of list(b.variants)) {
      const e = taken(v);
      if (e !== undefined) return err(409, e);
    }
    const p: Product = {
      id: newId(0x63),
      code,
      name: str(b.name),
      status: str(b.status) || "draft",
      categoryId: "",
      updatedAt: new Date().toISOString(),
      version: 1,
      ...(isObj(b.measureCm) ? { measureCm: b.measureCm } : {}),
      images: [],
      variants: list(b.variants).map(newVariant),
    };
    PRODUCTS.unshift(p);
    return ok(productOf(p), 201);
  }
  if ((m = /^\/catalog\/variants\/([^/]+)$/u.exec(path)) !== null && method === "PATCH") {
    const vid = m[1];
    const v = PRODUCTS.flatMap((p) => p.variants).find((x) => x.id === vid);
    if (v === undefined) return err(404, "not_found");
    if (Number(b.version) !== (v.version ?? 1)) return err(409, "version_conflict");
    const e = taken(b, v.id);
    if (e !== undefined) return err(409, e);
    v.version = (v.version ?? 1) + 1;
    if (typeof b.sku === "string") v.sku = b.sku.toUpperCase();
    if (typeof b.barcode === "string") v.barcode = b.barcode;
    if (typeof b.price === "number") v.price = b.price;
    if (typeof b.costPrice === "number") v.costPrice = b.costPrice;
    if (typeof b.status === "string") v.status = b.status;
    if (typeof b.weightGrams === "number") v.weightGrams = b.weightGrams;
    if (b.weightGrams === null) delete v.weightGrams;
    const owner = PRODUCTS.find((p) => p.variants.includes(v));
    return ok(owner === undefined ? {} : variantOf(owner, v));
  }
  if ((m = /^\/catalog\/attributes\/([^/]+)\/values$/u.exec(path)) !== null) {
    const a = ATTRIBUTES.find((x) => x.id === m?.[1]);
    if (a === undefined) return err(404, "not_found");
    const v = { id: newId(0x81), attributeId: a.id, value: str(b.value), position: a.values.length };
    a.values.push(v);
    return ok(v, 201);
  }
  if ((m = /^\/catalog\/products\/([^/]+)(\/.*)?$/u.exec(path)) !== null) {
    const p = PRODUCTS.find((x) => x.id === m?.[1]);
    const rest = m[2] ?? "";
    if (p === undefined) return err(404, "not_found");
    if (rest === "" && method === "PATCH") {
      const bad = bump(p, b.version);
      if (bad !== undefined) return bad;
      if (typeof b.name === "string") p.name = b.name;
      if (typeof b.status === "string") p.status = b.status;
      if (isObj(b.measureCm)) p.measureCm = b.measureCm;
      if (b.measureCm === null) delete p.measureCm;
      return ok(productOf(p));
    }
    if (rest === "/classification" && method === "PUT") {
      const bad = bump(p, b.version);
      if (bad !== undefined) return bad;
      p.categoryId = str(b.categoryId);
      p.attributeValueIds = strings(b.attributeValueIds);
      p.tagIds = strings(b.tagIds);
      return ok(classificationOf(p));
    }
    if (rest === "/variants" && method === "POST") {
      const e = taken(b);
      if (e !== undefined) return err(409, e);
      const bad = bump(p, b.productVersion);
      if (bad !== undefined) return bad;
      const v = newVariant(b);
      p.variants.push(v);
      return ok(variantOf(p, v), 201);
    }
    if (rest.startsWith("/images")) {
      const images = imagesOfProduct(p);
      const [, , imageId] = rest.split("/");
      const version = method === "DELETE" ? (query.get("productVersion") ?? p.version ?? 1) : b.productVersion;
      const bad = bump(p, version);
      if (bad !== undefined) return bad;
      const colorOf = typeof b.color === "string" ? { color: b.color } : {};
      if (method === "POST") {
        const fileId = str(b.fileId);
        images.push({ id: newId(0x83), fileId, url: fileUrl(fileId), ...colorOf });
      } else if (method === "DELETE") {
        p.images = images.filter((i) => i.id !== imageId);
      } else if (imageId === "order") {
        p.images = strings(b.imageIds).flatMap((x) => images.find((i) => i.id === x) ?? []);
      } else {
        p.images = images.map((i) => (i.id === imageId ? { id: i.id, fileId: i.fileId, url: i.url, ...colorOf } : i));
      }
      touchPhoto(p);
      return ok(productOf(p), method === "POST" ? 201 : 200);
    }
    return undefined;
  }
  if (path === "/inventory/suppliers" && method === "POST") {
    const s = { id: newId(0x85), name: str(b.name), phone: str(b.phone), note: "", status: "active", version: 1 };
    SUPPLIERS.push(s);
    return ok(s, 201);
  }
  if (path === "/inventory/documents" && method === "POST") {
    const doc = {
      id: newId(0x86),
      code: `PN${String(seq)}`,
      warehouseId: str(b.warehouseId),
      kind: str(b.kind),
      status: "draft",
      supplierName: "",
      note: str(b.note),
      version: 1,
      createdAt: new Date().toISOString(),
      lines: [],
    };
    DOCS.set(doc.id, { doc, lines: [] });
    return ok(doc, 201);
  }
  if ((m = /^\/inventory\/documents\/([^/]+)\/(lines|post)$/u.exec(path)) !== null) {
    const d = DOCS.get(m[1] ?? "");
    if (d === undefined) return err(404, "not_found");
    if (Number(b.version) !== d.doc.version) return err(409, "version_conflict");
    d.doc.version = d.doc.version + 1;
    if (m[2] === "lines") d.lines = list(b.lines);
    else {
      d.doc.status = "posted";
      const at = WAREHOUSES.findIndex((w) => w.id === d.doc.warehouseId);
      for (const l of d.lines) {
        const v = PRODUCTS.flatMap((p) => p.variants).find((x) => x.id === l.variantId);
        if (v === undefined || at < 0) continue;
        v.at = v.at.map((s, i) => (i === at ? stockOf(s.onHand + Number(l.quantity)) : s));
        if (typeof l.unitCost === "number") v.avgCost = l.unitCost;
      }
    }
    return ok({ ...d.doc, lines: d.lines });
  }
  if (path === "/files/uploads") {
    // Giới hạn của mục đích product_image (platform/files).
    if (Number(b.sizeBytes) > 20 * 1024 * 1024) return err(422, "file_too_large");
    if (!["image/jpeg", "image/png", "image/webp"].includes(str(b.contentType)))
      return err(422, "file_type_not_allowed");
    const fileId = newId(0x87);
    FILES.set(fileId, { type: str(b.contentType) });
    return ok(
      { fileId, putUrl: fileUrl(fileId), headers: {}, expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
      201,
    );
  }
  if ((m = /^\/files\/([^/]+)\/complete$/u.exec(path)) !== null) {
    return FILES.has(m[1] ?? "") ? ok(fileInfo(m[1] ?? "")) : undefined;
  }
  return undefined;
}

/** Trả lời giả cho các đường của form sản phẩm; undefined: đường khác. */
export function sanPhamFormGia(method: string, url: URL, body: Obj, key: string): FormReply | undefined {
  const path = url.pathname.replace("/api/v1", "");
  if (path === "/gia/san-pham") {
    fail = typeof body.loi === "string" ? { loi: body.loi, sau: body.sau === true } : {};
    return undefined; // fakeSanPhamList nhận tiếp phần kho, giá, che.
  }
  if (path === "/gia/san-pham/nhat-ky") return ok(log);
  if (path === "/gia/san-pham/nguoi-khac") {
    const p = PRODUCTS.find((x) => x.code === body.code);
    if (p !== undefined) p.version = (p.version ?? 1) + 1;
    const c = CATEGORIES.find((x) => x.slug === body.code);
    if (c !== undefined) c.version++;
    return ok({ version: p?.version });
  }
  if (method === "GET") {
    if (path === "/catalog/attributes") return ok(ATTRIBUTES);
    if (path === "/catalog/tags") return ok(TAGS);
    if (path === "/inventory/suppliers") return ok(SUPPLIERS);
    const file = /^\/files\/([^/]+)$/u.exec(path)?.[1];
    if (file !== undefined) return FILES.has(file) ? ok(fileInfo(file)) : undefined;
    const m = /^\/catalog\/products\/([^/]+)(\/classification)?$/u.exec(path);
    if (m === null) return undefined;
    if (view.che === "tai-chi-tiet") return { status: 0, body: null, hang: true };
    if (view.che === "loi-chi-tiet") return err(500, "internal");
    const p = PRODUCTS.find((x) => x.id === m[1]);
    if (p === undefined) return err(404, "not_found");
    return ok(m[2] === undefined ? productOf(p) : classificationOf(p));
  }
  const call = `${method} ${path}`;
  log.push({ call, key });
  const down = fail.loi !== undefined && fail.loi === stepOf(method, path);
  if (down && fail.sau !== true) return { status: 0, body: null, drop: true };
  // Gửi lại cùng khóa trả đúng kết quả cũ (ADR-41).
  const reply = replies.get(key) ?? write(method, path, body, url.searchParams);
  if (reply !== undefined && key !== "" && reply.status < 500) replies.set(key, reply);
  return down ? { status: 0, body: null, drop: true } : reply;
}
