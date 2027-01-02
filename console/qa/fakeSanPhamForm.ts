// API giả cho form thêm, sửa sản phẩm (hồ sơ "thuong" của dev:gia): ghi thật vào dữ liệu của fakeSanPhamList để lưu xong
// thấy ở danh sách. Thử ca lỗi (rồi bấm Lưu trên màn):
//   POST /api/v1/gia/san-pham {"loi": "thuoc-tinh" | "tao" | "phan-loai" | "sua" | "con" | "anh" | "phieu" | "dong" | "ghi-so" | "sua-phieu" | "xoa-phieu" | "danh-muc"}
//     bước đó mất kết nối tới khi gửi {} ; thêm "sau": true thì máy chủ làm xong rồi mới mất kết nối.
//   POST /api/v1/gia/san-pham/nguoi-khac {"code": "EA27.001"}  người khác vừa sửa (lần lưu sau báo 409).
//   GET  /api/v1/gia/san-pham/nhat-ky  các lệnh ghi đã nhận kèm Idempotency-Key.
import type { ArticleBlock, Product as ApiProduct, ProductStatus, Variant as ApiVariant } from "../src/api/index.ts";
import { CATEGORIES, writeCategory } from "./fakeDanhMuc.ts";
import { historyOf, listBrandsFake, promotionsOf, touchBrand, writeBrand } from "./fakeThuongHieu.ts";
import { listAttributesFake, touchAttribute, writeAttribute } from "./fakeThuocTinh.ts";
import { PHIEU, docOut, ghiPhieu, suaXoaPhieu, thieuHang } from "./fakeKho.ts";
import {
  DELETED,
  PRODUCTS,
  deletedItem,
  id,
  restoreExpiredFake,
  stockOf,
  trash,
  untrash,
  view,
  type Product,
  type Variant,
} from "./fakeSanPhamList.ts";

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
const STATUS: readonly ProductStatus[] = ["draft", "active", "out_of_stock", "discontinued"];
const statusOf = (v: unknown) => STATUS.find((s) => s === v);

let fail: { loi?: string; sau?: boolean } = {};
const log: { call: string; key: string }[] = [];
const replies = new Map<string, FormReply>();
// Bắt đầu cao hơn số dòng có sẵn (0 đến 154): mã của sản phẩm mới không trùng sản phẩm cũ.
let seq = 1000;
const newId = (kind: number) => id(kind, ++seq);

const TAGS = ["Hàng mới", "Bán chạy", "Hè 2027"].map((name, i) => ({ id: id(0x82, i), code: `n${String(i)}`, name }));
const SUPPLIERS: Obj[] = ["Xưởng may Hà Nội", "Vải Ninh Hiệp"].map((name, i) => ({
  id: id(0x85, 900 + i),
  name,
  phone: "",
  note: "",
  status: "active",
  version: 1,
}));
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

function variantOf(p: Product, v: Variant): ApiVariant {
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

function productOf(p: Product): ApiProduct {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    description: p.description ?? "",
    article: p.article ?? [],
    articleHtml: "",
    status: p.status,
    version: p.version ?? 1,
    unit: p.unit ?? "Chiếc",
    barcode: p.barcode ?? "",
    createdAt: p.updatedAt,
    createdByName: "Quyên",
    ...(p.brandId === undefined ? {} : { brandId: p.brandId }),
    ...(view.kho === false || p.supplierId === undefined
      ? {}
      : { supplierId: p.supplierId, supplierName: str(SUPPLIERS.find((s) => s.id === p.supplierId)?.name) }),
    ...(view.gia === false || p.wholesalePrice === undefined ? {} : { wholesalePrice: p.wholesalePrice }),
    ...(p.measureCm === undefined ? {} : { measureCm: p.measureCm }),
    variants: p.variants.map((v) => variantOf(p, v)),
    images: imagesOfProduct(p).map((i, position) => ({
      id: i.id,
      fileId: i.fileId,
      position,
      status: "ready",
      variants: [{ width: 160, format: "jpeg" as const, url: i.url }],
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

/** Mã vạch, thương hiệu, nhà cung cấp, giá sỉ: vắng giữ nguyên, null hay "" là bỏ. */
function setDetails(p: Product, b: Obj) {
  if (typeof b.barcode === "string") p.barcode = b.barcode;
  if (typeof b.brandId === "string") p.brandId = b.brandId;
  if (b.brandId === null) delete p.brandId;
  if (typeof b.supplierId === "string") p.supplierId = b.supplierId;
  if (b.supplierId === null) delete p.supplierId;
  if (typeof b.wholesalePrice === "number") p.wholesalePrice = b.wholesalePrice;
  if (b.wholesalePrice === null) delete p.wholesalePrice;
}
const barcodeTaken = (b: Obj, self?: Product) =>
  str(b.barcode) !== "" && PRODUCTS.some((p) => p !== self && p.barcode === str(b.barcode));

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

const isBlocks = (v: unknown): v is ArticleBlock[] => Array.isArray(v);

/** Điều kiện lên kệ như product_readiness_v; đủ → []. */
function notReady(p: Product): string[] {
  const active = p.variants.filter((v) => v.status === "active");
  return [
    ...(active.length === 0 ? ["no_variant"] : []),
    ...(active.some((v) => v.price <= 0) ? ["no_price"] : []),
    ...(imagesOfProduct(p).length === 0 ? ["no_image"] : view.che === "anh-cho" ? ["image_processing"] : []),
    ...(p.categoryId === "" ? ["no_category"] : []),
  ];
}
const refuseShelf = (p: Product): FormReply => ({
  status: 422,
  body: { error: "not_ready_for_shelf", reasons: notReady(p), request_id: "qa-7f3a2c" },
});

/** Bước để giả lỗi mạng theo đường ghi. */
function stepOf(method: string, path: string): string {
  if (path.startsWith("/catalog/categories")) return "danh-muc";
  if (path.startsWith("/catalog/attribute")) return "thuoc-tinh";
  if (path === "/catalog/products") return "tao";
  if (path.endsWith("/classification")) return "phan-loai";
  if (path.includes("/images")) return "anh";
  if (path.startsWith("/catalog/products/") && path.endsWith("/delete")) return "xoa";
  if (path.endsWith("/restore")) return "khoi-phuc";
  if (path.includes("/variants")) return "con";
  if (path === "/inventory/documents") return "phieu";
  if (path.endsWith("/posted")) return "sua-phieu";
  if (path.startsWith("/inventory/documents/") && path.endsWith("/delete")) return "xoa-phieu";
  if (path.endsWith("/lines")) return "dong";
  if (path.endsWith("/post")) return "ghi-so";
  return method === "PATCH" ? "sua" : "";
}

function write(method: string, path: string, b: Obj, query: URLSearchParams): FormReply | undefined {
  let m: RegExpExecArray | null;
  const posted = suaXoaPhieu(method, path, b);
  if (posted !== undefined) return posted;
  const category = writeCategory(
    method,
    path,
    b,
    PRODUCTS.map((p) => p.categoryId),
  );
  if (category !== undefined) return category;
  const brand = writeBrand(method, path, b);
  if (brand !== undefined) return brand;
  const attribute = writeAttribute(method, path, b);
  if (attribute !== undefined) return attribute;
  if (path === "/catalog/products" && method === "POST") {
    const code = str(b.code).toUpperCase();
    if (PRODUCTS.some((p) => p.code.toUpperCase() === code)) return err(409, "code_taken");
    if (barcodeTaken(b)) return err(409, "barcode_taken");
    for (const v of list(b.variants)) {
      const e = taken(v);
      if (e !== undefined) return err(409, e);
    }
    const p: Product = {
      id: newId(0x63),
      code,
      name: str(b.name),
      status: statusOf(b.status) ?? "draft",
      categoryId: "",
      updatedAt: new Date().toISOString(),
      version: 1,
      ...(isObj(b.measureCm) ? { measureCm: b.measureCm } : {}),
      ...(typeof b.unit === "string" ? { unit: b.unit } : {}),
      images: [],
      description: str(b.description),
      article: isBlocks(b.article) ? b.article : [],
      variants: list(b.variants).map(newVariant),
    };
    if (p.status === "active" && notReady(p).length > 0) return refuseShelf(p);
    setDetails(p, b);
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
    if (b.status === "active" || b.status === "discontinued") v.status = b.status;
    if (typeof b.weightGrams === "number") v.weightGrams = b.weightGrams;
    if (b.weightGrams === null) delete v.weightGrams;
    const owner = PRODUCTS.find((p) => p.variants.includes(v));
    // Như máy chủ: sửa sản phẩm con cũng tăng version của sản phẩm.
    if (owner !== undefined) owner.version = (owner.version ?? 1) + 1;
    return ok(owner === undefined ? {} : variantOf(owner, v));
  }
  if ((m = /^\/catalog\/products\/([^/]+)\/restore$/u.exec(path)) !== null) {
    const d = DELETED.find((x) => x.p.id === m?.[1]);
    if (d === undefined) return err(404, "not_found");
    if (restoreExpiredFake(d)) return err(410, "restore_expired");
    if (Number(b.version) !== (d.p.version ?? 1)) return err(409, "version_conflict");
    return ok(productOf(untrash(d)));
  }
  if ((m = /^\/catalog\/products\/([^/]+)(\/.*)?$/u.exec(path)) !== null) {
    const p = PRODUCTS.find((x) => x.id === m?.[1]);
    const rest = m[2] ?? "";
    if (p === undefined) return err(404, "not_found");
    if (rest === "/delete" && method === "POST") {
      if (Number(b.version) !== (p.version ?? 1)) return err(409, "version_conflict");
      return ok(deletedItem(trash(p)));
    }
    if (rest === "" && method === "PATCH") {
      if (p.status === "draft" && b.status === "active" && notReady(p).length > 0) return refuseShelf(p);
      if (barcodeTaken(b, p)) return err(409, "barcode_taken");
      const bad = bump(p, b.version);
      if (bad !== undefined) return bad;
      if (typeof b.name === "string") p.name = b.name;
      p.status = statusOf(b.status) ?? p.status;
      if (typeof b.description === "string") p.description = b.description;
      if (isBlocks(b.article)) p.article = b.article;
      if (isObj(b.measureCm)) p.measureCm = b.measureCm;
      if (b.measureCm === null) delete p.measureCm;
      if (typeof b.unit === "string") p.unit = b.unit;
      setDetails(p, b);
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
      code: `${b.kind === "export" ? "PX" : "PN"}${String(seq)}`,
      warehouseId: str(b.warehouseId),
      kind: str(b.kind),
      status: "draft",
      supplierName: "",
      note: str(b.note),
      party: b.party === "supplier" ? "supplier" : "other",
      version: 1,
      createdAt: new Date().toISOString(),
      lines: [],
    };
    DOCS.set(doc.id, { doc, lines: [] });
    return ok(doc, 201);
  }
  if ((m = /^\/inventory\/documents\/([^/]+)\/(lines|post|cancel)$/u.exec(path)) !== null) {
    const d = DOCS.get(m[1] ?? "");
    if (d === undefined) return err(404, "not_found");
    if (Number(b.version) !== d.doc.version) return err(409, "version_conflict");
    if (d.doc.status !== "draft") return err(409, "document_not_draft");
    // Đổi giá nhập sản phẩm cần quyền xem giá vốn.
    if (m[2] === "post" && b.updateImportPrice === true && view.gia === false) return err(403, "forbidden");
    // Xuất quá số có thể bán: cả phiếu không ghi, phiếu giữ nguyên như giao dịch máy chủ lùi lại.
    if (m[2] === "post" && d.doc.kind === "export") {
      const short = thieuHang(str(d.doc.warehouseId), d.lines);
      if (short !== undefined)
        return { status: 409, body: { error: "insufficient_stock", ...short, request_id: "qa-7f3a2c" } };
    }
    d.doc.version = d.doc.version + 1;
    if (m[2] === "lines") d.lines = list(b.lines);
    else if (m[2] === "cancel") d.doc.status = "cancelled";
    else {
      d.doc.status = "posted";
      const lines = d.lines.map((l) => ({
        variantId: str(l.variantId),
        quantity: Number(l.quantity),
        ...(typeof l.unitCost === "number" ? { unitPrice: l.unitCost } : {}),
      }));
      ghiPhieu({
        at: new Date().toISOString(),
        code: str(d.doc.code),
        warehouseId: str(d.doc.warehouseId),
        direction: d.doc.kind === "export" ? "out" : "in",
        source: d.doc.party === "other" ? "other" : "supplier",
        lines,
        note: str(d.doc.note),
        createdByName: "Quyên",
        documentId: str(d.doc.id),
      });
      for (const l of lines) {
        const v = PRODUCTS.flatMap((p) => p.variants).find((x) => x.id === l.variantId);
        if (v === undefined || d.doc.kind !== "import" || l.unitPrice === undefined) continue;
        v.avgCost = l.unitPrice;
        if (b.updateImportPrice === true) v.costPrice = l.unitPrice;
      }
    }
    return ok(docOut(d.doc, d.lines));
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
    const d = DELETED.find((x) => x.p.code === body.code);
    const p = PRODUCTS.find((x) => x.code === body.code) ?? d?.p;
    if (body.xoa === true && p !== undefined) {
      if (d === undefined) trash(p);
      else untrash(d);
    } else if (p !== undefined) p.version = (p.version ?? 1) + 1;
    const phieu = PHIEU.find((x) => x.code === body.code);
    if (phieu !== undefined) phieu.version++;
    const c = CATEGORIES.find((x) => x.slug === body.code);
    if (c !== undefined) c.version++;
    touchAttribute(body.code);
    touchBrand(body.code);
    return ok({ version: p?.version });
  }
  if (method === "GET") {
    if (path === "/catalog/attributes") {
      if (view.che === "tai-tt") return { status: 0, body: null, hang: true };
      if (view.che === "loi-tt") return err(500, "internal");
      return ok(view.che === "rong-tt" ? [] : listAttributesFake());
    }
    if (path === "/catalog/brands") {
      if (view.che === "tai-th") return { status: 0, body: null, hang: true };
      if (view.che === "loi-th") return err(500, "internal");
      return ok(view.che === "rong-th" ? [] : listBrandsFake());
    }
    if (path === "/catalog/tags") return ok(TAGS);
    if (path === "/inventory/suppliers") return ok(SUPPLIERS);
    const doc = /^\/inventory\/documents\/([^/]+)$/u.exec(path)?.[1];
    if (doc !== undefined) {
      const d = DOCS.get(doc);
      return d === undefined ? err(404, "not_found") : ok(docOut(d.doc, d.lines));
    }
    const file = /^\/files\/([^/]+)$/u.exec(path)?.[1];
    if (file !== undefined) return FILES.has(file) ? ok(fileInfo(file)) : undefined;
    const m = /^\/catalog\/products\/([^/]+)(\/classification|\/promotions|\/history)?$/u.exec(path);
    if (m === null) return undefined;
    if (view.che === "tai-chi-tiet") return { status: 0, body: null, hang: true };
    if (view.che === "loi-chi-tiet") return err(500, "internal");
    const p = PRODUCTS.find((x) => x.id === m[1]);
    if (p === undefined) return err(404, "not_found");
    if (m[2] === "/promotions") return ok(promotionsOf(p));
    if (m[2] === "/history") return ok(historyOf(p));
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
