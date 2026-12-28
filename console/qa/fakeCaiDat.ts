// Màn Cài đặt giả cho hồ sơ "thuong" của dev:gia: nguồn đơn, tài khoản SPX, bảng phí ship báo khách, phí gợi ý trên form đơn, địa
// chỉ lấy hàng, thông tin shop. Chạy trong bộ nhớ, khởi động lại là về như đầu. Khóa kết nối không được giữ lại: chỉ nhớ đúng hay sai
// (User Secret có chữ "sai" là khóa sai). Thân gửi, lỗi, quyền chặt như máy chủ; bỏ một quyền bằng ?thu=bo-<quyền> trên
// đường dẫn màn (cùng cách /me của fakeTongQuan).
import type { FeeRule } from "../src/api/types.gen.ts";
import { donGia, hasVariant, SOURCE_ROWS, WAREHOUSE } from "./fakeDon.ts";
import { mauInGia } from "./fakeMauIn.ts";

type Obj = Record<string, unknown>;
interface Reply {
  status: number;
  body: unknown;
}

const ok = (body: unknown, status = 200): Reply => ({ status, body });
const err = (status: number, error: string): Reply => ({ status, body: { error, request_id: "gia-cd" } });
const uuid = (kind: number, n: number) =>
  `0195f3b2-00${kind.toString(16).padStart(2, "0")}-7000-8000-${String(n).padStart(12, "0")}`;
const OTHER_WAREHOUSE = "0195f3b2-0071-7000-8000-000000000001";
const CHECK_MS = 1_000;
const ITEM_GRAMS = 300;
const MAX_RULES = 100;

const chars = (s: unknown) => Array.from(String(s)).length;
/** Kiểm hợp đồng của máy chủ: đủ trường bắt buộc, không trường lạ. */
const shape = (body: Obj, required: readonly string[], optional: readonly string[] = []) =>
  required.every((k) => body[k] !== undefined) &&
  Object.keys(body).every((k) => required.includes(k) || optional.includes(k));
const BAD = () => err(400, "bad_request");

type Rule = FeeRule;

const rule = (n: number, patch: Partial<Rule>): Rule => ({
  id: uuid(0xf1, n),
  name: "",
  priority: 1,
  active: true,
  startsOn: "2026-12-01",
  version: 1,
  fee: 30_000,
  provinceCodes: [],
  wardCodes: [],
  wards: [],
  endsOn: null,
  ...{ valueFrom: null, qtyFrom: null, weightFrom: null },
  ...{ valueTo: null, qtyTo: null, weightTo: null },
  ...patch,
});

/** Theo thứ tự tạo. */
let RULES: Rule[] = [
  rule(1, { name: "Phí cố định", priority: 30 }),
  rule(2, { name: "Miễn phí đơn từ 700.000đ", valueFrom: 700_000, fee: 0 }),
  rule(3, {
    name: "Ưu đãi khách Hà Nội và TP Hồ Chí Minh mua từ 2 sản phẩm dịp cuối năm",
    priority: 5,
    active: false,
    endsOn: "2026-12-31",
    qtyFrom: 2,
    provinceCodes: ["T0", "T1"],
    fee: 15_000,
  }),
];
let ruleSeq = RULES.length;

interface Account {
  id: string;
  name: string;
  warehouseId: string;
  status: string;
  isDefaultForWarehouse: boolean;
  hasCredentials: boolean;
  version: number;
  lastCheckAt?: string;
  lastCheckResult?: string;
  /** Khóa sai; checkAt: đang kiểm tới lúc này. */
  bad?: boolean;
  checkAt?: number;
}

const ACCOUNTS: Account[] = [
  {
    id: uuid(0xf2, 1),
    name: "SPX shop chính",
    warehouseId: WAREHOUSE.id,
    status: "active",
    isDefaultForWarehouse: true,
    hasCredentials: true,
    version: 1,
    lastCheckAt: "2026-12-24T02:15:00Z",
    lastCheckResult: "ok",
  },
];

const view = (a: Account) => ({
  ...a,
  bad: undefined,
  checkAt: undefined,
  carrierKey: "spx",
  mode: "api",
  environment: "production",
  showOnWeb: false,
  webSort: 0,
  needsRewrap: false,
});

/** Địa giới SPX chưa khớp; bấm đồng bộ thì chạy nền, xong là khớp hết. */
let areasSyncedAt = Infinity;
const unmapped = (): Reply => {
  if (Date.now() >= areasSyncedAt) return ok({ items: [] });
  const items = Array.from({ length: 100 }, (_, i) => ({
    level: "ward",
    ourCode: String(i + 1).padStart(5, "0"),
    name: `Phường Chưa Khớp ${String(i + 1)}`,
    parentCode: "01",
  }));
  return ok({ items, nextCursor: "ward:00100" });
};

/** Việc kiểm chạy nền: tới giờ thì có kết quả. */
function settle(a: Account): void {
  if (a.checkAt === undefined || Date.now() < a.checkAt) return;
  delete a.checkAt;
  a.lastCheckAt = new Date().toISOString();
  a.lastCheckResult = a.bad === true ? "spx_credentials" : "ok";
  a.status = a.bad === true ? "auth_failed" : "active";
  a.version += 1;
}

const badKey = (credentials: unknown) => {
  const secret = (credentials as Obj | undefined)?.user_secret;
  return typeof secret === "string" && secret.toLowerCase().includes("sai");
};

function accounts(method: string, path: string, body: Obj): Reply | undefined {
  if (path === "/carrier-locations/unmapped") return unmapped();
  if (path === "/carrier-accounts") {
    if (method === "GET") {
      ACCOUNTS.forEach(settle);
      return ok({ items: ACCOUNTS.map(view) });
    }
    if (method !== "POST") return undefined;
    const a: Account = {
      id: uuid(0xf2, ACCOUNTS.length + 1),
      name: String(body.name),
      warehouseId: String(body.warehouseId),
      status: "draft",
      isDefaultForWarehouse: false,
      hasCredentials: body.credentials !== undefined,
      version: 1,
      bad: badKey(body.credentials),
    };
    ACCOUNTS.push(a);
    return ok(view(a), 201);
  }
  const hit = /^\/carrier-accounts\/([^/]+)(\/credentials|\/check|\/status|\/locations\/sync)?$/u.exec(path);
  if (hit === null) return undefined;
  const a = ACCOUNTS.find((x) => x.id === hit[1]);
  if (a === undefined) return err(404, "not_found");
  settle(a);
  if (hit[2] === "/locations/sync") {
    if (a.status !== "active") return err(409, "carrier_account_unavailable");
    areasSyncedAt = Date.now() + 4 * CHECK_MS;
    return ok({ jobId: uuid(0xf3, 2) }, 202);
  }
  if (hit[2] === "/check") {
    a.status = "checking";
    a.checkAt = Date.now() + CHECK_MS;
    return ok({ jobId: uuid(0xf3, 1) }, 202);
  }
  if (hit[2] === "/credentials") {
    Object.assign(a, { hasCredentials: true, bad: badKey(body.credentials), status: "draft", version: a.version + 1 });
    delete a.lastCheckAt;
    delete a.lastCheckResult;
    return ok(view(a));
  }
  if (body.version !== undefined && body.version !== a.version) return err(409, "version_conflict");
  if (hit[2] === "/status") a.status = String(body.status);
  else if (body.isDefaultForWarehouse === true) {
    for (const x of ACCOUNTS) if (x.warehouseId === a.warehouseId) x.isDefaultForWarehouse = false;
    a.isDefaultForWarehouse = true;
  }
  a.version += 1;
  return ok(view(a));
}

const within = (n: number, from: number | null, to: number | null) =>
  (from === null || n >= from) && (to === null || n <= to);

/** Như PickFee của máy chủ (plan PR CD-2): đang bật, trong hạn, thỏa mọi điều kiện; số ưu tiên nhỏ đứng trước. */
function pick(body: Obj): Reply {
  if (!shape(body, ["lines", "subtotal", "provinceCode", "wardCode"])) return BAD();
  const lines = body.lines as { variantId: string; qty: number }[];
  if (lines.length < 1 || lines.length > 100 || lines.some((l) => l.qty < 1 || l.qty > 10_000)) return BAD();
  if (lines.some((l) => !hasVariant(l.variantId))) return err(422, "variant_not_found");
  const qty = lines.reduce((n, l) => n + l.qty, 0);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const hit = [...RULES]
    .reverse()
    .sort((a, b) => a.priority - b.priority)
    .find(
      (r) =>
        r.active &&
        r.startsOn <= today &&
        (r.endsOn === null || r.endsOn >= today) &&
        within(Number(body.subtotal), r.valueFrom, r.valueTo) &&
        within(qty, r.qtyFrom, r.qtyTo) &&
        within(qty * ITEM_GRAMS, r.weightFrom, r.weightTo) &&
        (r.provinceCodes.length + r.wardCodes.length === 0 ||
          r.provinceCodes.includes(String(body.provinceCode)) ||
          r.wardCodes.includes(String(body.wardCode))),
    );
  return ok({
    ruleId: hit?.id ?? null,
    ruleName: hit?.name ?? "",
    fee: hit?.fee ?? 0,
    hasRules: RULES.length > 0,
  });
}

const RULE_FIELDS = [
  ..."name priority active startsOn endsOn valueFrom valueTo qtyFrom qtyTo weightFrom weightTo".split(" "),
  ..."provinceCodes wardCodes fee".split(" "),
];

/** Như FeeRuleInput.Validate của máy chủ, sau bước kiểm hợp đồng. */
function badRule(b: Rule): Reply | undefined {
  if (chars(b.name) > 100) return BAD();
  const ordered = (from: number | null, to: number | null) =>
    (from ?? 0) >= 0 && (to ?? 0) >= 0 && (from === null || to === null || from <= to);
  const fine =
    b.name.trim() !== "" &&
    b.priority >= 1 &&
    b.priority <= 30 &&
    (b.endsOn === null || b.endsOn >= b.startsOn) &&
    ordered(b.valueFrom, b.valueTo) &&
    ordered(b.qtyFrom, b.qtyTo) &&
    ordered(b.weightFrom, b.weightTo) &&
    b.fee >= 0 &&
    b.fee <= 10_000_000;
  return fine ? undefined : err(422, "setting_out_of_range");
}

function rules(method: string, url: URL, path: string, body: Obj): Reply | undefined {
  const base = "/settings/shipping-fee-rules";
  if (path === base) {
    if (method === "GET")
      return ok({
        items: [...RULES]
          .reverse()
          .sort((a, b) => a.priority - b.priority)
          .map(withWards),
      });
    if (method !== "POST") return undefined;
    if (!shape(body, RULE_FIELDS)) return BAD();
    const made = rule(ruleSeq + 1, { ...(body as Partial<Rule>), id: uuid(0xf1, ruleSeq + 1), version: 1 });
    const bad = badRule(made);
    if (bad !== undefined) return bad;
    if (RULES.length >= MAX_RULES) return err(422, "too_many_fee_rules");
    ruleSeq += 1;
    RULES.push(made);
    return ok(withWards(made), 201);
  }
  if (!path.startsWith(`${base}/`) || (method !== "PUT" && method !== "DELETE")) return undefined;
  if (method === "PUT" && !shape(body, [...RULE_FIELDS, "version"])) return BAD();
  const version = method === "DELETE" ? Number(url.searchParams.get("version")) : body.version;
  const at = RULES.findIndex((r) => r.id === path.slice(base.length + 1));
  const old = RULES[at];
  if (old === undefined) return err(404, "not_found");
  const next = { ...old, ...(body as Partial<Rule>), id: old.id, version: old.version + 1 };
  const bad = method === "PUT" ? badRule(next) : undefined;
  if (bad !== undefined) return bad;
  if (version !== old.version) return err(409, "version_conflict");
  if (method === "DELETE") {
    RULES = RULES.filter((r) => r !== old);
    return ok(null, 204);
  }
  RULES[at] = next;
  return ok(withWards(next));
}

let SHIPPING: Obj = {
  stuckHours: { awaiting_pickup: 48, shipping: 72, delivery_failed: 24, returning: 168, cancel_requested: 24 },
  callbackDeadlineHours: 24,
  pollMinutes: { awaiting_pickup: 120, shipping: 60, delivery_failed: 30, returning: 360, cancel_requested: 15 },
  defaultWeightGramsPerItem: ITEM_GRAMS,
  quoteValidMinutes: 30,
  returnRisk: { watchMinReturned: 1, highMinReturned: 2, highRateBp: 3000 },
  codOverdueDays: 14,
  agedDays: { held: 20, inTransit: 180 },
  feeOnRefuse: 30_000,
  version: 0,
};

function shipping(method: string, body: Obj): Reply | undefined {
  if (method === "GET") return ok(SHIPPING);
  if (method !== "PUT") return undefined;
  const { feeOnRefuse: old, ...rest } = SHIPPING;
  if (!shape(body, Object.keys(rest), ["feeOnRefuse"])) return BAD();
  const fee = Number(body.feeOnRefuse ?? old);
  if (fee !== 0 && (fee < 5_000 || fee > 100_000)) return err(422, "setting_out_of_range");
  if (body.version !== SHIPPING.version) return err(409, "version_conflict");
  SHIPPING = { ...body, feeOnRefuse: fee, version: Number(SHIPPING.version) + 1 };
  return ok(SHIPPING);
}

/** Mọi tỉnh, xã của danh mục giả của fakeDon. */
function allUnits() {
  const units = (query: string) =>
    (
      donGia("GET", new URL(`http://gia/api/v1/admin-units${query}`), {})?.body as {
        items: { code: string; name: string }[];
      }
    ).items;
  return units("").flatMap((p) => [p, ...units(`?parent=${p.code}`)]);
}

/** Tên xã kèm mức phí. Mã không còn trong danh mục thì máy chủ trả chính mã đó làm tên. */
function withWards(r: Rule): Rule {
  if (r.wardCodes.length === 0) return { ...r, wards: [] };
  const all = allUnits();
  return { ...r, wards: r.wardCodes.map((code) => ({ code, name: all.find((u) => u.code === code)?.name ?? code })) };
}

/** Như NormalizePhone của máy chủ: lưu và trả dạng +84…. */
const vnPhone = (s: unknown) =>
  String(s)
    .replace(/[\s.-]/gu, "")
    .replace(/^(\+84|84|0)(?=\d)/u, "+84");

let SHOP = { name: "", phone: "", address: "", version: 0 };
/** Màn đang khóa khối này: máy chủ giữ nguyên bản đang lưu. */
let BUSINESS = { name: "", address: "", taxCode: "", place: "" };

const PICKUPS = new Map<string, Obj & { version: number }>([
  [
    WAREHOUSE.id,
    {
      warehouseId: WAREHOUSE.id,
      version: 1,
      name: "Kho ELIMAZ",
      phone: "+84900000000",
      line: "1 Đường Thử",
      provinceCode: "T1",
      wardCode: "T1X0",
    },
  ],
  [OTHER_WAREHOUSE, { warehouseId: OTHER_WAREHOUSE, version: 1 }],
]);

function shop(method: string, body: Obj, manage: boolean): Reply {
  const units = allUnits();
  const area = (code: unknown) => units.find((u) => u.code === code)?.name ?? "";
  const senders = [...PICKUPS.values()]
    .filter((p) => p.line !== undefined)
    .map((p) => ({
      warehouseId: p.warehouseId,
      phone: p.phone,
      address: `${String(p.line)}, ${area(p.wardCode)}, ${area(p.provinceCode)}`,
    }));
  const view = () => ({ ...SHOP, senders, ...(manage ? { business: BUSINESS } : {}) });
  if (method === "GET") return ok(view());
  if (!shape(body, ["version", "name", "phone", "address"], ["business"])) return BAD();
  const { name, phone, address } = body;
  if (chars(name) > 100 || chars(phone) > 20 || chars(address) > 300) return BAD();
  const raw = String(phone).trim();
  const clean = raw === "" ? "" : vnPhone(raw);
  if (clean !== "" && !/^\+84[1-9]\d{8,9}$/u.test(clean)) return err(422, "invalid_phone");
  if (String(name).trim() === "") return err(422, "setting_out_of_range");
  if (body.version !== SHOP.version) return err(409, "version_conflict");
  SHOP = { name: String(name).trim(), phone: clean, address: String(address).trim(), version: SHOP.version + 1 };
  if (body.business !== undefined) BUSINESS = body.business as typeof BUSINESS;
  return ok(view());
}

/** Máy chủ trả thêm tên xã khi kho đã có xã và mã còn trong danh mục. */
function withWardName(p: Obj): Obj {
  const name = allUnits().find((u) => u.code === p.wardCode)?.name;
  return name === undefined ? p : { ...p, wardName: name };
}

function pickup(method: string, id: string, body: Obj): Reply {
  const old = PICKUPS.get(id);
  if (old === undefined) return err(404, "not_found");
  if (method === "GET") return ok(withWardName(old));
  if (body.version !== old.version) return err(409, "version_conflict");
  const next = { ...old, ...body, phone: vnPhone(body.phone), version: old.version + 1 };
  PICKUPS.set(id, next);
  return ok(withWardName(next));
}

/** Như CreateSource, UpdateSource của máy chủ: bỏ trắng hai đầu, tên trùng phân biệt hoa thường, so version. */
function sources(method: string, path: string, body: Obj): Reply | undefined {
  const hit = /^\/traffic-sources(?:\/([^/]+))?$/u.exec(path);
  if (hit === null || (method !== "POST" && method !== "PATCH")) return undefined;
  const old = SOURCE_ROWS.find((s) => s.id === hit[1]);
  if (method === "PATCH") {
    if (old === undefined) return err(404, "not_found");
    if (body.version !== old.version) return err(409, "version_conflict");
  }
  const name = typeof body.name === "string" ? body.name.trim() : old?.name;
  if (typeof body.name === "string" && chars(body.name) > 80) return BAD();
  if (name === undefined || name === "") return err(422, "invalid_input");
  // Trùng tên không phân biệt hoa thường, có phân biệt dấu (migration 0831).
  const lower = name.toLowerCase();
  if (SOURCE_ROWS.some((s) => s !== old && s.name.toLowerCase() === lower)) return err(409, "already_exists");
  if (old !== undefined) {
    old.name = name;
    if (typeof body.active === "boolean") old.active = body.active;
    old.version += 1;
    return ok(old);
  }
  const n = SOURCE_ROWS.length;
  const made = { id: uuid(0x31, n), name, active: true, position: n, version: 1 };
  SOURCE_ROWS.push(made);
  return ok(made, 201);
}

/** Quyền máy chủ đòi ở từng đường (x-permission). Đọc thông tin shop, mẫu đang dùng chỉ cần đăng nhập. */
function needs(method: string, path: string): string | null {
  if (path === "/orders/shipping-fee") return "order.create";
  if (path === "/settings/shop") return method === "GET" ? null : "shop.settings.manage";
  if (path.startsWith("/settings/print-templates/history")) return "print.templates.read";
  if (path.startsWith("/settings/print-templates")) return method === "GET" ? null : "print.templates.manage";
  if (path === "/fulfillment-settings") return method === "GET" ? "fulfillment.read" : "fulfillment.settings.manage";
  if (path.startsWith("/settings/shipping-fee-rules") || path.endsWith("/pickup")) return "fulfillment.settings.manage";
  if (path.startsWith("/traffic-sources")) return method === "GET" ? null : "order.settings.manage";
  return null;
}

const DONE = new Map<string, Reply>();

export function caiDatGia(
  method: string,
  url: URL,
  body: Obj,
  key: string | undefined,
  referer?: string,
): Reply | undefined {
  const path = url.pathname.replace("/api/v1", "");
  const thu = referer === undefined ? null : new URL(referer).searchParams.get("thu");
  const off = new Set(thu?.split(",") ?? []);
  const can = (p: string) => !off.has(`bo-${p}`);
  const need = needs(method, path);
  if (need !== null && !can(need)) return err(403, "forbidden");
  // Gửi lại cùng khóa thì nhận lại đúng kết quả cũ, như máy chủ.
  const old = key === undefined ? undefined : DONE.get(key);
  if (old !== undefined) return old;
  let r: Reply | undefined;
  const at = /^\/inventory\/warehouses\/([^/]+)\/pickup$/u.exec(path);
  if (method === "POST" && path === "/orders/shipping-fee") r = pick(body);
  else if (at !== null) r = pickup(method, at[1] ?? "", body);
  else if (path === "/fulfillment-settings") r = shipping(method, body);
  else if (path === "/settings/shop") r = shop(method, body, can("shop.settings.manage"));
  else if (path.startsWith("/settings/print-templates")) r = mauInGia(method, url, body);
  else r = sources(method, path, body) ?? accounts(method, path, body) ?? rules(method, url, path, body);
  if (key !== undefined && r !== undefined && r.status < 500) DONE.set(key, r);
  return r;
}
