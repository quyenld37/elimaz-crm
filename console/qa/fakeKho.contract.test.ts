// Dữ liệu giả của Kho phải đúng hình dạng openapi: đủ trường bắt buộc, không thừa trường, ẩn đúng phần thiếu quyền.
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadSpec } from "./fakeApi.ts";
import { PHIEU, khoGia } from "./fakeKho.ts";
import { kiemKhoGia } from "./fakeKiemKho.ts";
import { sanPhamFormGia } from "./fakeSanPhamForm.ts";
import { PRODUCTS, WAREHOUSES, view } from "./fakeSanPhamList.ts";

type Obj = Record<string, unknown>;
const spec = loadSpec(join(import.meta.dirname, "../../openapi/openapi.yaml"));
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Gộp $ref, allOf thành một schema phẳng. */
function flat(s: Obj): Obj {
  if (typeof s.$ref === "string") return flat(spec.schemas[s.$ref.split("/").pop() ?? ""] ?? {});
  if (!Array.isArray(s.allOf)) return s;
  const parts = list(s.allOf).map(flat);
  return {
    type: "object",
    properties: Object.assign({}, ...parts.map((p) => p.properties)),
    required: parts.flatMap((p) => listOf(p.required)),
  };
}

function wrong(v: unknown, schema: Obj, at: string): string[] {
  const s = flat(schema);
  if (Array.isArray(s.enum)) return s.enum.includes(v) ? [] : [`${at}: ngoài enum ${String(v)}`];
  if (s.type === "array")
    return Array.isArray(v) && isObj(s.items)
      ? v.flatMap((x, i) => wrong(x, isObj(s.items) ? s.items : {}, `${at}[${String(i)}]`))
      : [`${at}: không phải mảng`];
  if (isObj(s.properties)) {
    if (!isObj(v)) return [`${at}: không phải đối tượng`];
    const props = s.properties;
    const missing = (Array.isArray(s.required) ? s.required : []).filter((k) => v[String(k)] === undefined);
    return [
      ...missing.map((k) => `${at}.${String(k)}: thiếu`),
      ...Object.entries(v).flatMap(([k, x]) => {
        if (x === undefined) return [];
        const p = props[k];
        return isObj(p) ? wrong(x, p, `${at}.${k}`) : [`${at}.${k}: thừa`];
      }),
    ];
  }
  if (s.type === "integer") return Number.isInteger(v) ? [] : [`${at}: không phải số nguyên`];
  if (s.type === "string") return typeof v === "string" ? [] : [`${at}: không phải chuỗi`];
  if (s.type === "boolean") return typeof v === "boolean" ? [] : [`${at}: không phải boolean`];
  return [];
}

let seq = 0;
/** Gọi API giả; câu 2xx phải khớp schema của hợp đồng. */
function call(method: string, path: string, body: Obj = {}) {
  const url = new URL(`http://gia/api/v1${path}`);
  const key = `k${String(++seq)}`;
  const r = kiemKhoGia(method, url, body, key) ?? sanPhamFormGia(method, url, body, key) ?? khoGia(method, url);
  if (r === undefined) throw new Error(`không có đường giả ${method} ${path}`);
  const op = spec.ops
    .filter((o) => o.method === method && o.match.test(url.pathname))
    .sort((a, b) => b.fixed - a.fixed)[0];
  // Qua JSON như trên dây: trường undefined biến mất.
  const data: unknown = r.body === null ? null : JSON.parse(JSON.stringify(r.body));
  if (r.status < 300 && op?.schema != null) expect(wrong(data, op.schema, path).slice(0, 8)).toEqual([]);
  return { status: r.status, body: isObj(data) ? data : {} };
}

const items = (path: string) => list(call("GET", path).body.items);
const main = WAREHOUSES[0]?.id ?? "";
afterEach(() => {
  view.gia = true;
});

describe("phiếu nhập, xuất giả", () => {
  it("danh sách, dòng và phiếu đúng hợp đồng", () => {
    expect(items("/inventory/moves?limit=100")).toHaveLength(100);
    expect(items("/inventory/move-lines?limit=100")).toHaveLength(100);
    for (const p of PHIEU.slice(0, 12)) call("GET", `/inventory/moves/${encodeURIComponent(p.key)}`);
  });

  it("thiếu quyền giá: chỉ phiếu mang giá bán (giao hàng, bán lẻ, trả hàng) còn tiền", () => {
    const sold = ["delivery", "retail", "retail_return"];
    view.gia = false;
    const all = items("/inventory/moves?limit=100");
    expect(all.filter((m) => m.total !== undefined && !sold.includes(String(m.source)))).toEqual([]);
    expect(all.some((m) => m.total !== undefined)).toBe(true);
    const lines = items("/inventory/move-lines?limit=100");
    expect(lines.filter((l) => l.unitPrice !== undefined && !sold.includes(String(l.source)))).toEqual([]);
  });

  it("kiểm kho và phiếu có dòng thiếu giá không có tổng; version chỉ ở phiếu sửa được", () => {
    const all = items("/inventory/moves?limit=100");
    expect(all.filter((m) => m.source === "stocktake" && m.total !== undefined)).toEqual([]);
    for (const p of PHIEU.slice(0, 12)) {
      const d = call("GET", `/inventory/moves/${encodeURIComponent(p.key)}`).body;
      expect(d.version !== undefined).toBe(d.editable);
      const priced = list(d.lines).every((l) => l.unitPrice !== undefined);
      if (!priced) expect(d.total).toBeUndefined();
    }
  });

  it("mã khớp đúng, không theo ngày; khoảng ngày mặc định 30, quá 366 hay limit quá 100 thì 400", () => {
    const old = PHIEU.find((p) => p.code === "PN8900") ?? PHIEU[119];
    expect(items(`/inventory/moves?code=${old?.code.toLowerCase() ?? ""}`).map((m) => m.code)).toEqual([old?.code]);
    expect(items("/inventory/moves?code=PN")).toEqual([]);
    const month = Date.now() - 31 * 86_400_000;
    expect(items("/inventory/moves?limit=100").every((m) => Date.parse(String(m.at)) > month)).toBe(true);
    const year = new Date(Date.now() - 400 * 86_400_000).toISOString();
    expect(call("GET", `/inventory/moves?from=${year}`).status).toBe(400);
    expect(call("GET", "/inventory/moves?limit=101").status).toBe(400);
  });

  it("lập, ghi sổ, sửa, xóa: đúng hợp đồng và mã lỗi của máy chủ", () => {
    const v = PRODUCTS[0]?.variants[0];
    const doc = call("POST", "/inventory/documents", { warehouseId: main, kind: "import", note: "" }).body;
    expect(doc.party).toBe("other");
    const id = String(doc.id);
    call("PUT", `/inventory/documents/${id}/lines`, {
      version: 1,
      lines: [{ variantId: v?.id, quantity: 2, unitCost: 111_000 }],
    });
    call("GET", `/inventory/documents/${id}`);
    view.gia = false;
    expect(call("POST", `/inventory/documents/${id}/post`, { version: 2, updateImportPrice: true }).status).toBe(403);
    view.gia = true;
    call("POST", `/inventory/documents/${id}/post`, { version: 2, updateImportPrice: true });
    expect(v?.costPrice).toBe(111_000);
    expect(call("POST", `/inventory/documents/${id}/post`, { version: 3 }).body.error).toBe("document_not_draft");
    const sent = { version: 1, party: "other", note: "x", lines: [{ variantId: v?.id, quantity: 3 }] };
    expect(call("PUT", `/inventory/documents/${id}/posted`, sent).status).toBe(200);
    expect(call("POST", `/inventory/documents/${id}/delete`, { version: 1 }).body.error).toBe("version_conflict");
    expect(call("POST", `/inventory/documents/${id}/delete`, { version: 2 }).status).toBe(204);
    // Đã xóa: sửa, xóa lần nữa là document_not_editable.
    expect(call("PUT", `/inventory/documents/${id}/posted`, sent).body.error).toBe("document_not_editable");
    expect(call("POST", `/inventory/documents/${id}/delete`, { version: 3 }).body.error).toBe("document_not_editable");
  });

  it("xóa phiếu nhập mà hàng đã xuất bớt: insufficient_stock kèm variantId, available", () => {
    const v = PRODUCTS[1]?.variants[0];
    const lines = [{ variantId: v?.id, quantity: 500 }];
    const post = (kind: string) => {
      const id = String(call("POST", "/inventory/documents", { warehouseId: main, kind, note: "" }).body.id);
      call("PUT", `/inventory/documents/${id}/lines`, { version: 1, lines });
      call("POST", `/inventory/documents/${id}/post`, { version: 2 });
      return id;
    };
    const received = post("import");
    post("export");
    const r = call("POST", `/inventory/documents/${received}/delete`, { version: 1 });
    expect(r.body).toMatchObject({ error: "insufficient_stock", variantId: v?.id });
    expect(typeof r.body.available).toBe("number");
  });
});

describe("kiểm kho giả", () => {
  it("danh sách, phiếu, quét, gõ số, bù trừ, hủy đúng hợp đồng", () => {
    const all = items("/inventory/stocktakes?limit=100");
    for (const status of ["open", "applied", "cancelled"])
      call("GET", `/inventory/stocktakes/${String(all.find((c) => c.status === status)?.id)}`);
    const c = call("POST", "/inventory/stocktakes", { warehouseId: main }).body;
    const at = `/inventory/stocktakes/${String(c.id)}`;
    const v = PRODUCTS[0]?.variants[0];
    call("POST", `${at}/increments`, { code: v?.sku, by: 1 });
    call("PUT", `${at}/lines/${v?.id ?? ""}`, { counted: 3, lineVersion: 1 });
    const read = call("GET", at).body;
    call("POST", `${at}/apply`, { version: read.version });
    const other = call("POST", "/inventory/stocktakes", { warehouseId: main }).body;
    call("POST", `/inventory/stocktakes/${String(other.id)}/cancel`, { version: 1 });
  });
});
