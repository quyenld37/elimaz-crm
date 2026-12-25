// Màn Cài đặt giả cho hồ sơ "thuong" của dev:gia: nguồn đơn, tài khoản SPX, bảng phí ship báo khách, phí gợi ý trên form đơn, địa
// chỉ lấy hàng, thông tin shop. Chạy trong bộ nhớ, khởi động lại là về như đầu. Khóa kết nối không được giữ lại: chỉ nhớ đúng hay sai
// (User Secret có chữ "sai" là khóa sai).
import type { FeeRule } from "../src/screens/cai-dat-don/pendingApi.ts";
import { donGia, SOURCE_ROWS, WAREHOUSE } from "./fakeDon.ts";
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
  const hit = /^\/carrier-accounts\/([^/]+)(\/credentials|\/check|\/status)?$/u.exec(path);
  if (hit === null) return undefined;
  const a = ACCOUNTS.find((x) => x.id === hit[1]);
  if (a === undefined) return err(404, "not_found");
  settle(a);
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
  const lines = body.lines as { qty: number }[];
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

function rules(method: string, url: URL, path: string, body: Obj): Reply | undefined {
  const base = "/settings/shipping-fee-rules";
  if (path === base) {
    if (method === "GET") return ok({ items: RULES.map(withWards) });
    if (method !== "POST") return undefined;
    const made = rule(++ruleSeq, { ...(body as Partial<Rule>), id: uuid(0xf1, ruleSeq), version: 1 });
    RULES.push(made);
    return ok(made, 201);
  }
  if (!path.startsWith(`${base}/`)) return undefined;
  const at = RULES.findIndex((r) => r.id === path.slice(base.length + 1));
  const old = RULES[at];
  if (old === undefined) return err(404, "not_found");
  const version = method === "DELETE" ? Number(url.searchParams.get("version")) : body.version;
  if (version !== old.version) return err(409, "version_conflict");
  if (method === "DELETE") {
    RULES = RULES.filter((r) => r !== old);
    return ok(null, 204);
  }
  const next = { ...old, ...(body as Partial<Rule>), id: old.id, version: old.version + 1 };
  RULES[at] = next;
  return ok(next);
}

/** Mọi tỉnh, xã của danh mục giả của fakeDon. */
function allUnits() {
  const units = (query: string) =>
    (
      donGia("GET", new URL(`http://gia/api/v1/admin-units${query}`), {})?.body as {
        items: { code: string; name: string }[];
      }
    ).items;
  return units("").flatMap((p) => units(`?parent=${p.code}`));
}

/** Tên xã kèm mức phí, như máy chủ trả. */
function withWards(r: Rule): Rule {
  if (r.wardCodes.length === 0) return { ...r, wards: [] };
  const all = allUnits();
  return { ...r, wards: r.wardCodes.flatMap((code) => all.filter((u) => u.code === code)) };
}

/** Như NormalizePhone của máy chủ: lưu và trả dạng +84…. */
const vnPhone = (s: unknown) =>
  String(s)
    .replace(/[\s.-]/gu, "")
    .replace(/^(\+84|84|0)(?=\d)/u, "+84");

let SHOP = { name: "", phone: "", address: "", version: 0 };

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

function shop(method: string, body: Obj): Reply {
  if (method === "GET") return ok(SHOP);
  if (body.version !== SHOP.version) return err(409, "version_conflict");
  const phone = String(body.phone) === "" ? "" : vnPhone(body.phone);
  SHOP = { name: String(body.name), phone, address: String(body.address), version: SHOP.version + 1 };
  return ok(SHOP);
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
  if (name === undefined || name === "" || Array.from(name).length > 80) return err(422, "invalid_input");
  if (SOURCE_ROWS.some((s) => s !== old && s.name === name)) return err(409, "already_exists");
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

const DONE = new Map<string, Reply>();

export function caiDatGia(method: string, url: URL, body: Obj, key: string | undefined): Reply | undefined {
  const path = url.pathname.replace("/api/v1", "");
  // Gửi lại cùng khóa thì nhận lại đúng kết quả cũ, như máy chủ.
  const old = key === undefined ? undefined : DONE.get(key);
  if (old !== undefined) return old;
  let r: Reply | undefined;
  const at = /^\/inventory\/warehouses\/([^/]+)\/pickup$/u.exec(path);
  if (method === "POST" && path === "/orders/shipping-fee") r = pick(body);
  else if (at !== null) r = pickup(method, at[1] ?? "", body);
  else if (path === "/settings/shop") r = shop(method, body);
  else if (path.startsWith("/settings/print-templates")) r = mauInGia(method, url, body);
  else r = sources(method, path, body) ?? accounts(method, path, body) ?? rules(method, url, path, body);
  if (key !== undefined && r !== undefined && r.status < 500) DONE.set(key, r);
  return r;
}
