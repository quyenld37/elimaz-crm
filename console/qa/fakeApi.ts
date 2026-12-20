// API giả cho máy dò vỡ và công cụ chụp màn thật (Task 634, 721): sinh câu trả lời cho MỌI đường của `openapi/openapi.yaml` từ schema, theo
// một hồ sơ dữ liệu khó (qa/hardData.ts). Không gọi máy chủ nào; dữ liệu bịa, tất định (cùng hồ sơ ra cùng dữ liệu).
// Đọc schema: $ref, allOf (gộp), oneOf/anyOf (lấy nhánh đầu, đặt đúng giá trị discriminator), enum (xoay theo dòng),
// format (uuid, date, date-time, uri, ip), mảng (mảng ngoài cùng lấy số dòng của hồ sơ, mảng lồng tối đa 2).
import { readFileSync } from "node:fs";
import type { Page, Route } from "@playwright/test";
import yaml from "js-yaml";
import {
  HARD_COUNT,
  HARD_COUNTS,
  HARD_MONEY,
  HARD_MONEYS,
  HARD_TEXTS,
  PROFILES,
  longWord,
  type HardProfile,
  type ProfileName,
} from "./hardData.ts";
import { meGrants, patchSanPham } from "./fakeSanPham.ts";

type Schema = Record<string, unknown>;

/**
 * Tên miền của mọi địa chỉ (ảnh, liên kết) API giả sinh ra: `.invalid` là tên miền dành riêng (RFC 2606), không bao
 * giờ trỏ tới máy thật; công cụ mở trang trả ảnh giả cho nó và chặn mọi origin khác.
 */
export const QA_HOST = "qa.invalid";

export interface Op {
  method: string;
  /** Mẫu đường của hợp đồng, vd. /api/v1/catalog/products/{id}. */
  template: string;
  match: RegExp;
  /** Số đoạn cố định, để ưu tiên /x/moi hơn /x/{id}. */
  fixed: number;
  status: number;
  schema: Schema | null;
}

export interface Spec {
  ops: Op[];
  schemas: Record<string, Schema>;
  /** Mọi giá trị x-permission của hợp đồng: /me giả cấp đủ, để mọi màn mở được. */
  permissions: string[];
}

export interface FakeResult {
  status: number;
  body: unknown;
  /** Đường không có trong hợp đồng (bộ kiểm báo riêng). */
  unknown?: boolean;
  /** Không trả lời (hồ sơ "tai"). */
  hang?: true;
}

const isObj = (v: unknown): v is Schema => typeof v === "object" && v !== null && !Array.isArray(v);
const METHODS = ["get", "post", "put", "patch", "delete"];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function pickResponse(responses: unknown): { status: number; schema: Schema | null } {
  if (!isObj(responses)) return { status: 200, schema: null };
  const codes = Object.keys(responses)
    .filter((c) => /^2\d\d$/u.test(c))
    .sort();
  const code = codes[0] ?? "200";
  const r = responses[code];
  const content = isObj(r) ? r.content : undefined;
  const jsonPart = isObj(content) ? content["application/json"] : undefined;
  const schema = isObj(jsonPart) && isObj(jsonPart.schema) ? jsonPart.schema : null;
  return { status: Number(code), schema };
}

export function loadSpec(file: string): Spec {
  const doc: unknown = yaml.load(readFileSync(file, "utf8"));
  if (!isObj(doc) || !isObj(doc.paths)) throw new Error(`${file}: không đọc được paths`);
  const components = isObj(doc.components) ? doc.components : {};
  const schemas: Record<string, Schema> = {};
  if (isObj(components.schemas)) {
    for (const [k, v] of Object.entries(components.schemas)) if (isObj(v)) schemas[k] = v;
  }
  const ops: Op[] = [];
  const perms = new Set<string>();
  for (const [template, item] of Object.entries(doc.paths)) {
    if (!isObj(item)) continue;
    for (const m of METHODS) {
      const op = item[m];
      if (!isObj(op)) continue;
      if (typeof op["x-permission"] === "string") perms.add(op["x-permission"]);
      const parts = template.split("/");
      const re = parts.map((p) => (/^\{.+\}$/u.test(p) ? "[^/]+" : escapeRe(p))).join("/");
      ops.push({
        method: m.toUpperCase(),
        template,
        match: new RegExp(`^${re}$`, "u"),
        fixed: parts.filter((p) => !p.startsWith("{")).length,
        ...pickResponse(op.responses),
      });
    }
  }
  ops.sort((a, b) => b.fixed - a.fixed);
  return { ops, schemas, permissions: [...perms].sort() };
}

export function findOp(spec: Spec, method: string, pathname: string): Op | undefined {
  return spec.ops.find((o) => o.method === method && o.match.test(pathname));
}

interface Ctx {
  spec: Spec;
  profile: HardProfile;
  /** Số mảng đã đi qua (0: chưa gặp mảng nào). */
  arrays: number;
  /** Thứ tự dòng trong mảng ngoài cùng, để dữ liệu đổi theo dòng. */
  row: number;
  depth: number;
  key: string;
  seen: readonly string[];
  /** Đếm chung của một câu trả lời: mỗi uuid một số, không trùng khóa (bắt đầu theo operation). */
  serial: { n: number };
}

function resolve(ctx: Ctx, s: Schema): { schema: Schema; ref?: string } {
  const ref = s.$ref;
  if (typeof ref !== "string") return { schema: s };
  const name = ref.replace("#/components/schemas/", "");
  const target = ctx.spec.schemas[name];
  if (target === undefined) throw new Error(`thiếu schema ${ref}`);
  return { schema: target, ref: name };
}

function uuid(ctx: Ctx): string {
  ctx.serial.n++;
  return `0195f3b2-0000-7000-8000-${ctx.serial.n.toString(16).padStart(12, "0")}`;
}

/** Chữ thường theo tên trường (cho hồ sơ không ép chữ dài). */
function plainText(key: string, row: number): string {
  const k = key.toLowerCase();
  const n = String(row + 1);
  if (k.includes("code") || k.includes("sku")) return `DAM${n.padStart(4, "0")}`;
  if (k.includes("name") || k.includes("title") || k.includes("label")) return `Đầm suông công sở cổ vuông ${n}`;
  if (k.includes("note") || k.includes("reason") || k.includes("message") || k.includes("description")) {
    return "Khách hay đổi size, tư vấn kỹ số đo trước khi chốt.";
  }
  if (k.includes("address") || k.includes("street")) return "12 ngõ 45 Trần Duy Hưng, Phường Trung Hòa";
  return `Mẫu ${n}`;
}

function genString(ctx: Ctx, s: Schema): string | null {
  const key = ctx.key;
  const text = ctx.profile.text;
  if (key === "nextCursor") return ctx.profile.rows >= 200 || text === "tron" ? "qa-next" : null;
  if (Array.isArray(s.enum) && s.enum.length > 0) {
    const v: unknown = s.enum[ctx.row % s.enum.length];
    return typeof v === "string" ? v : String(v);
  }
  const minute = String(ctx.row % 60).padStart(2, "0");
  switch (s.format) {
    case "uuid":
      return uuid(ctx);
    case "date-time":
      return `2026-11-30T07:${minute}:00Z`;
    case "date":
      return "2026-11-30";
    case "uri":
      return `https://${QA_HOST}/${String(ctx.row)}.png`;
    case "ip":
      return "203.0.113.7";
    case "binary":
    case "password":
      return "";
    default:
      break;
  }
  const k = key.toLowerCase();
  let v: string;
  if (k.includes("phone")) v = "0912345678";
  else if (k.includes("email")) v = `lan${String(ctx.row)}@${QA_HOST}`;
  else if (k.endsWith("url")) v = `https://${QA_HOST}/${String(ctx.row)}.png`;
  else if (k.includes("color")) v = "#c0392b";
  else if (k === "currency") v = "VND";
  else if (k.endsWith("id") || k.endsWith("ids")) v = uuid(ctx);
  else if (k.endsWith("at") || k.includes("date") || k.includes("time")) v = `2026-11-30T07:${minute}:00Z`;
  else if (text === null) v = plainText(key, ctx.row);
  else if (text === "tron") {
    v = HARD_TEXTS[ctx.row % HARD_TEXTS.length] ?? "";
    // Mã (SKU, mã đơn, mã tỉnh…) luôn khác nhau ở dữ liệu thật; chữ khó lặp mỗi 5 dòng thì thêm số dòng, đặt ở đầu
    // vì maxLength cắt đuôi.
    // Từ vòng thứ hai (dòng 6 trở đi) chữ khác cũng thêm số dòng: danh sách, nhãn của khách không có hai mục y hệt.
    if (k.includes("code") || k.includes("sku") || ctx.row >= HARD_TEXTS.length) v = `${String(ctx.row + 1)} ${v}`;
  } else v = longWord(text);
  if (typeof s.maxLength === "number" && Array.from(v).length > s.maxLength) {
    v = Array.from(v).slice(0, s.maxLength).join("");
  }
  return v;
}

function genNumber(ctx: Ctx, s: Schema, integer: boolean): number {
  const k = ctx.key.toLowerCase();
  const hard = ctx.profile.text !== null || ctx.profile.rows >= 200;
  let v: number;
  const mixed = ctx.profile.text === "tron";
  if (k === "total" || k === "count") {
    // Số đếm của một danh sách (tổng, số theo nhóm): không nhỏ hơn số dòng; lớn hơn chỉ khi còn trang sau (nextCursor),
    // để ảnh không có "1–10 / 0 đơn" hay tab "Tất cả 0" cạnh bảng có dòng.
    const more = ctx.profile.rows >= 200 || mixed;
    const base = mixed ? (HARD_COUNTS[ctx.row % HARD_COUNTS.length] ?? 0) : hard ? HARD_COUNT : 0;
    return more ? Math.max(base, ctx.profile.rows) : ctx.profile.rows;
  }
  if (k.startsWith("prepaid")) {
    // Đã thu trước: 0 như phần lớn đơn thu hộ thật; bằng tổng đơn thì mọi đơn "đã thu đủ", không ghi phiếu thu được.
    v = 0;
  } else if (/amount|price|total|money|cod|fee|cost|revenue|sum|value|paid|refund|discount|subtotal/u.test(k)) {
    v = mixed ? (HARD_MONEYS[ctx.row % HARD_MONEYS.length] ?? 0) : hard ? HARD_MONEY : 1_800_000;
  } else if (/count|qty|quantity|stock|onhand|available|orders|units|sold|reserved/u.test(k)) {
    v = mixed ? (HARD_COUNTS[ctx.row % HARD_COUNTS.length] ?? 0) : hard ? HARD_COUNT : 12;
  } else if (/percent|rate|ratio|share/u.test(k)) {
    v = integer ? 42 : 0.4242;
  } else if (k === "version") {
    v = 3;
  } else {
    v = integer ? (hard ? HARD_COUNT : 7) : 1.5;
  }
  if (typeof s.maximum === "number" && v > s.maximum) v = s.maximum;
  if (typeof s.minimum === "number" && v < s.minimum) v = s.minimum;
  return v;
}

function mergeAllOf(ctx: Ctx, parts: unknown[]): Schema {
  const props: Schema = {};
  const required: string[] = [];
  for (const p of parts) {
    if (!isObj(p)) continue;
    const { schema } = resolve(ctx, p);
    const inner = Array.isArray(schema.allOf) ? mergeAllOf(ctx, schema.allOf) : schema;
    if (isObj(inner.properties)) Object.assign(props, inner.properties);
    if (Array.isArray(inner.required)) for (const r of inner.required) if (typeof r === "string") required.push(r);
  }
  return { type: "object", properties: props, required };
}

/** Nhánh đầu của oneOf/anyOf; có discriminator thì đặt đúng giá trị cho nhánh đó. */
function pickBranch(ctx: Ctx, s: Schema, list: unknown[]): unknown {
  const first = list[0];
  if (!isObj(first)) return null;
  const value = gen({ ...ctx, depth: ctx.depth + 1 }, first);
  const disc = s.discriminator;
  if (isObj(disc) && typeof disc.propertyName === "string" && isObj(value)) {
    const ref = typeof first.$ref === "string" ? first.$ref : "";
    const mapping = isObj(disc.mapping) ? disc.mapping : {};
    const tag = Object.entries(mapping).find(([, r]) => r === ref)?.[0] ?? ref.replace("#/components/schemas/", "");
    if (tag !== "") value[disc.propertyName] = tag;
  }
  return value;
}

function genObject(ctx: Ctx, s: Schema): Schema {
  const out: Schema = {};
  if (isObj(s.properties)) {
    for (const [k, v] of Object.entries(s.properties)) {
      // Dòng chẵn: đơn chưa gửi hãng (không có vận đơn), để màn có đơn còn ghi phiếu thu, chi, miễn hoàn được; nếu
      // không thì mọi đơn đều "đã gửi hãng" vì trường *Id nào cũng được điền.
      if (k === "currentShipmentId" && ctx.row % 2 === 0) continue;
      // Dòng chẵn chưa xóa (chi tiết là dòng 0): bản ghi đã xóa thì màn ẩn mọi thao tác (vd. gộp khách).
      if (k === "deletedAt" && ctx.row % 2 === 0) continue;
      if (isObj(v)) out[k] = gen({ ...ctx, key: k, depth: ctx.depth + 1 }, v);
    }
    // Chỉ số khách (CustomerStats…): thành công + hoàn = số đơn, tỉ lệ hoàn tính từ số hoàn, như máy chủ tính.
    const orders = out.orderCount;
    if (typeof orders === "number" && "returnedCount" in out && "deliveredCount" in out) {
      const returned = Math.floor(orders / 5);
      out.returnedCount = returned;
      out.deliveredCount = orders - returned;
      if ("returnRateBp" in out) out.returnRateBp = orders === 0 ? 0 : Math.round((returned * 10000) / orders);
    }
  } else if (isObj(s.additionalProperties)) {
    const add = s.additionalProperties;
    for (const k of ["a", "b"]) out[k] = gen({ ...ctx, key: k, depth: ctx.depth + 1 }, add);
  }
  return out;
}

/** Số đếm theo nhóm (*Counts): không nhóm nào lớn hơn tổng; còn trang sau thì tổng không nhỏ hơn cộng các nhóm, để tab
 *  "Tất cả" không bé hơn tab con. Hết trang thì giữ tổng bằng số dòng (các nhóm có thể chồng nhau). */
function fitCounts(ctx: Ctx, out: Schema): Schema {
  const total = out.total;
  if (typeof total !== "number") return out;
  let sum = 0;
  for (const [k, v] of Object.entries(out)) {
    if (k === "total" || typeof v !== "number") continue;
    const g = Math.min(v, total);
    out[k] = g;
    sum += g;
  }
  if (ctx.profile.rows >= 200 || ctx.profile.text === "tron") {
    out.total = Math.max(total, sum);
  }
  return out;
}

function gen(ctx: Ctx, raw: Schema): unknown {
  const { schema: s, ref } = resolve(ctx, raw);
  // Schema đệ quy hay quá sâu: dừng bằng giá trị rỗng hợp lệ nhất.
  if (ref !== undefined && ctx.seen.filter((x) => x === ref).length >= 2) return s.type === "array" ? [] : null;
  if (ctx.depth > 12) return null;
  const next: Ctx = ref === undefined ? ctx : { ...ctx, seen: [...ctx.seen, ref] };
  if (Array.isArray(s.allOf)) return genObject(next, mergeAllOf(next, s.allOf));
  if (ref?.endsWith("Counts") === true && isObj(s.properties)) return fitCounts(next, genObject(next, s));
  if (Array.isArray(s.oneOf)) return pickBranch(next, s, s.oneOf);
  if (Array.isArray(s.anyOf)) return pickBranch(next, s, s.anyOf);
  switch (s.type) {
    case "array": {
      const items = isObj(s.items) ? s.items : {};
      const outer = next.arrays === 0;
      const n = outer ? next.profile.rows : Math.min(next.profile.rows, 2);
      return Array.from({ length: n }, (_, i) =>
        // Mảng lồng (nhãn của khách, dòng của đơn): mỗi phần tử một dòng kế tiếp, không lặp y hệt phần tử đầu.
        gen({ ...next, arrays: next.arrays + 1, row: outer ? i : next.row + i, depth: next.depth + 1 }, items),
      );
    }
    case "string":
      return genString(next, s);
    case "integer":
      return genNumber(next, s, true);
    case "number":
      return genNumber(next, s, false);
    case "boolean":
      return next.row % 2 === 0;
    default:
      if (isObj(s.properties) || isObj(s.additionalProperties)) return genObject(next, s);
      return null;
  }
}

/** Câu trả lời giả cho một yêu cầu. `pathname` không kèm query; `query` chỉ đọc bộ lọc theo id (vd. customerId). */
export function fakeResponse(
  spec: Spec,
  method: string,
  pathname: string,
  profileName: ProfileName,
  query?: URLSearchParams,
): FakeResult {
  const profile: HardProfile = PROFILES[profileName];
  if (pathname.startsWith("/health/")) return { status: 200, body: { status: "ok" } };
  if (pathname === "/api/v1/me") {
    return {
      status: 200,
      body: {
        userId: "0195f3b2-0000-7000-8000-000000000001",
        email: `qa@${QA_HOST}`,
        grants: meGrants(spec.permissions, profileName).map((permission) => ({
          permission,
          scope: { type: "all", id: "" },
        })),
      },
    };
  }
  if (profile.hang === true) return { status: 0, body: null, hang: true };
  if (profile.status !== undefined) {
    const error = profile.status === 403 ? "forbidden" : "internal";
    return { status: profile.status, body: { error, request_id: "qa-7f3a2c" } };
  }
  const op = findOp(spec, method, pathname);
  if (op === undefined) return { status: 404, body: { error: "not_found", request_id: "qa-404" }, unknown: true };
  if (op.schema === null) return { status: op.status, body: null };
  // Mỗi đường (kể cả tham số trong đường) một khoảng id riêng (2^20 id): màn ghép danh sách từ nhiều câu trả lời (dòng
  // thời gian, tiền đã thu, mỗi phiếu trả một lần gọi) không trùng key như khi cùng đếm từ 1; cùng đường thì id ổn định.
  // shortcut: băm 20 bit nên hai đường có thể trùng khoảng (khoảng 1 phần triệu), đổi sang bảng đếm nếu gặp.
  let h = 0x811c9dc5;
  for (const ch of `${method} ${pathname}`) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  const serial = { n: ((h % 0xfffff) + 1) * 0x100000 };
  const ctx: Ctx = { spec, profile, arrays: 0, row: 0, depth: 0, key: "", seen: [], serial };
  const row = method === "GET" ? listRow(spec, pathname, profileName) : undefined;
  // Dữ liệu khó riêng của từng module (bộ sinh theo schema không tạo được): Sản phẩm (Task 723).
  if (row === undefined) {
    const list = filterById(gen(ctx, op.schema), query);
    return { status: op.status, body: patchSanPham(method, op.template, list, profileName) };
  }
  // Khung chi tiết của một dòng danh sách: cùng dòng đó (tên, mã, chỉ số…), không phải bản ghi khác.
  const body = gen({ ...ctx, row: row.index }, op.schema);
  if (isObj(body)) {
    for (const [k, v] of Object.entries(row.item)) if (k in body) body[k] = v;
    if ("rootId" in body) body.rootId = row.item.id;
  }
  return { status: op.status, body };
}

/** Danh sách lọc theo một id (`?customerId=`…): mọi dòng mang đúng id đó, như máy chủ lọc (đơn của một khách). */
function filterById(body: unknown, query: URLSearchParams | undefined): unknown {
  if (query === undefined || !isObj(body) || !Array.isArray(body.items)) return body;
  for (const [k, v] of query) {
    if (!k.endsWith("Id") || !/^[0-9a-f-]{36}$/u.test(v)) continue;
    for (const it of body.items) if (isObj(it) && k in it) it[k] = v;
  }
  return body;
}

/** GET /x/{id} mà GET /x là danh sách có dòng mang đúng id đó: trả dòng ấy và thứ tự của nó. */
function listRow(spec: Spec, pathname: string, profileName: ProfileName): { index: number; item: Schema } | undefined {
  const m = /^(.+)\/([0-9a-f-]{36})$/u.exec(pathname);
  if (m === null) return undefined;
  const [, parent = "", id] = m;
  if (findOp(spec, "GET", parent) === undefined) return undefined;
  const list = fakeResponse(spec, "GET", parent, profileName).body;
  const items: unknown = isObj(list) ? list.items : list;
  if (!Array.isArray(items)) return undefined;
  const index = items.findIndex((x) => isObj(x) && x.id === id);
  const item: unknown = items[index];
  return isObj(item) ? { index, item } : undefined;
}

/** Trả API giả cho mọi yêu cầu /api, /health của trang; luồng realtime mở và im (không trả lời), như e2e/fixtures.ts. */
export async function routeFakeApi(
  page: Page,
  spec: Spec,
  profileName: ProfileName,
  onHit?: (method: string, pathname: string, r: FakeResult) => void,
): Promise<void> {
  await page.route(
    (u) => /^\/(api|health)\//u.test(u.pathname),
    async (route: Route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.pathname === "/api/v1/stream") return;
      const r = fakeResponse(spec, req.method(), url.pathname, profileName, url.searchParams);
      onHit?.(req.method(), url.pathname, r);
      if (r.hang === true) return;
      await route.fulfill({
        status: r.status,
        contentType: "application/json",
        body: r.body === null && r.status === 204 ? "" : JSON.stringify(r.body),
      });
    },
  );
}
