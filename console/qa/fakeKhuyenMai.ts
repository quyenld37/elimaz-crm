// Coupon giả cho hồ sơ "thuong" của dev:gia: mã lẻ và đợt mã đủ bốn tab, thêm, sửa, tắt, xóa trong bộ nhớ. fakeDon.ts gọi
// checkCode, takeCode, releaseCode nên lên đơn, hủy đơn đổi số lượt thật. Để thử lỗi mạng: đặt tên chương trình là "mất mạng".
type Obj = Record<string, unknown>;
interface Reply {
  status: number;
  body: unknown;
}
interface Code {
  id: string;
  code: string;
  used: number;
  active: boolean;
  /** Tắt theo cả đợt: bật lại đợt thì bật lại; mã tắt riêng thì giữ nguyên tắt. */
  offByBatch?: boolean;
  givenAt?: string;
}
interface Prog {
  id: string;
  kind: "coupon" | "batch";
  name: string;
  prefix: string;
  purpose: "manual" | "birthday" | "imported";
  discountKind: "percent" | "fixed";
  value: number;
  maxDiscount: number | null;
  minSubtotal: number;
  validFrom: number;
  validTo: number;
  active: boolean;
  maxUses: number | null;
  version: number;
  codes: Code[];
}
interface Use {
  id: string;
  codeId: string;
  order: Obj;
  discount: number;
  createdAt: string;
  releasedAt?: string;
  delivered: () => boolean;
}

const DAY = 86_400_000;
const VN = 7 * 3_600_000;
const now = Date.now();
/** 0 giờ hôm nay, giờ Việt Nam. */
const today = Math.floor((now + VN) / DAY) * DAY - VN;
let seq = 0;
const newId = () => `0195f3b2-00a0-7000-8000-${(++seq).toString(16).padStart(12, "0")}`;
const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const num = (v: unknown, d = 0) => (typeof v === "number" ? v : d);
const ok = (body: unknown, status = 200): Reply => ({ status, body });
const err = (status: number, error: string, extra: Obj = {}): Reply => ({
  status,
  body: { error, request_id: "gia-km", ...extra },
});

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomCode(prefix: string, n: number): string {
  let x = (n + 1) * 2_654_435_761 + prefix.length * 97;
  let out = "";
  for (let i = 0; i < 8; i++) {
    x = (x * 1_103_515_245 + 12_345) % 2_147_483_648;
    out += LETTERS[Math.floor(x / 65_536) % LETTERS.length] ?? "A";
  }
  return prefix === "" ? out : `${prefix}-${out}`;
}
const codesFor = (list: readonly string[]): Code[] =>
  list.map((code) => ({ id: newId(), code, used: 0, active: true }));

let salt = 0;
function prog(p: Partial<Prog> & { name: string }, codes: readonly string[] | number): Prog {
  const list =
    typeof codes === "number"
      ? Array.from({ length: codes }, (_, i) => randomCode(p.prefix ?? "", (salt += 1) * 7 + i))
      : codes;
  const made = codesFor(list);
  const kind = p.kind ?? (typeof codes === "number" ? "batch" : "coupon");
  return {
    // Mã lẻ: chương trình chính là mã đó.
    id: kind === "coupon" ? (made[0]?.id ?? newId()) : newId(),
    kind,
    prefix: "",
    purpose: "manual",
    discountKind: "fixed",
    value: 50_000,
    maxDiscount: null,
    minSubtotal: 0,
    validFrom: today - 10 * DAY,
    validTo: today + 21 * DAY,
    active: true,
    maxUses: 1,
    version: 1,
    codes: made,
    ...p,
  };
}
const setUsed = (p: Prog, used: number) => {
  for (const c of p.codes) c.used = used;
  return p;
};
const patch = (p: Prog, from: number, to: number, c: Partial<Code>) => {
  p.codes.slice(from, to).forEach((x) => Object.assign(x, c));
  return p;
};

const given = new Date(now - DAY).toISOString();
const thousand = prog({ name: "Tri ân khách quen tháng 12", prefix: "TRIAN", value: 30_000 }, 1000);
patch(thousand, 40, 90, { givenAt: given });
patch(thousand, 90, 95, { active: false });
const birthday = prog(
  { name: "Quà sinh nhật website tháng 12", prefix: "SN", purpose: "birthday", minSubtotal: 300_000 },
  24,
);
patch(birthday, 0, 15, { givenAt: given });

// Mới tạo đứng đầu.
const PROGRAMS: Prog[] = [
  prog({ name: "Mã chào khách mới", maxUses: null, minSubtotal: 200_000 }, ["CHAO50"]),
  prog({ name: "Mã 10% cuối năm", discountKind: "percent", value: 1000, maxDiscount: 50_000, maxUses: 100 }, [
    "CUOINAM10",
  ]),
  thousand,
  setUsed(prog({ name: "Xả hàng Noel, sắp hết lượt", maxUses: 200, value: 40_000 }, ["NOEL40"]), 188),
  prog({ name: "Mã chỉ dùng hết hôm nay", maxUses: 50, value: 25_000, validTo: today + DAY }, ["HOMNAY25"]),
  prog(
    { name: "Tết Nguyên đán 2027", validFrom: today + 20 * DAY, validTo: today + 45 * DAY, prefix: "TET", maxUses: 2 },
    300,
  ),
  prog(
    {
      name: "Quốc tế Phụ nữ 8/3 dành cho khách hàng thân thiết đã mua từ ba đơn trở lên trong năm",
      discountKind: "percent",
      value: 1250,
      maxDiscount: 1_200_000,
      minSubtotal: 12_000_000,
      validFrom: today + 60 * DAY,
      validTo: today + 75 * DAY,
      maxUses: 1000,
    },
    ["PHUNU83-KHACHTHANTHIET-2027-ELMZ"],
  ),
  birthday,
  prog({ name: "Mã livestream tháng 11", active: false, value: 20_000, maxUses: 500 }, ["LIVE20"]),
  prog({ name: "Mã thử của phòng bán hàng", active: false, validTo: today - 5 * DAY }, ["THUNGHIEM"]),
  setUsed(
    prog({ name: "Mã 20/10", validFrom: today - 80 * DAY, validTo: today - 60 * DAY, maxUses: 300 }, ["PN2010"]),
    214,
  ),
  setUsed(prog({ name: "Mã tặng khách VIP, đã hết lượt", value: 200_000, maxUses: 1 }, ["VIP200"]), 1),
  ...Array.from({ length: 33 }, (_, i) =>
    setUsed(
      prog(
        {
          name: `Khuyến mại cũ số ${String(33 - i)}`,
          validFrom: today - (120 + i * 7) * DAY,
          validTo: today - (110 + i * 7) * DAY,
          maxUses: 100,
          value: 10_000 * ((i % 9) + 1),
        },
        [`CU${String(100 + 33 - i)}`],
      ),
      (i * 13) % 97,
    ),
  ),
];
const USES: Use[] = [];

const sum = (l: readonly number[]) => l.reduce((a, b) => a + b, 0);
const spent = (p: Prog, c: Code) => p.maxUses !== null && c.used >= p.maxUses;
const left = (p: Prog) => (p.maxUses === null ? null : sum(p.codes.map((c) => Math.max(0, (p.maxUses ?? 0) - c.used))));
function stateOf(p: Prog): "running" | "upcoming" | "disabled" | "ended" {
  if (!p.active) return "disabled";
  if (Date.now() >= p.validTo || p.codes.every((c) => spent(p, c))) return "ended";
  return Date.now() < p.validFrom ? "upcoming" : "running";
}
function view(p: Prog): Obj {
  const rest = left(p);
  const all = (p.maxUses ?? 0) * p.codes.length;
  return {
    kind: p.kind,
    id: p.id,
    name: p.name,
    ...(p.kind === "coupon" ? { code: p.codes[0]?.code } : {}),
    prefix: p.prefix,
    codeLength: p.codes[0]?.code.length ?? 0,
    purpose: p.purpose,
    quantity: p.codes.length,
    usedCount: sum(p.codes.map((c) => c.used)),
    givenCount: p.codes.filter((c) => c.givenAt !== undefined).length,
    discountKind: p.discountKind,
    value: p.value,
    ...(p.maxDiscount === null ? {} : { maxDiscount: p.maxDiscount }),
    minSubtotal: p.minSubtotal,
    validFrom: new Date(p.validFrom).toISOString(),
    validTo: new Date(p.validTo).toISOString(),
    status: p.active ? "active" : "disabled",
    state: stateOf(p),
    nearlyUsedUp: stateOf(p) === "running" && rest !== null && rest * 10 < all,
    ...(p.maxUses === null ? {} : { maxUses: p.maxUses }),
    version: p.version,
    createdAt: new Date(p.validFrom).toISOString(),
  };
}
const usesOf = (p: Prog) => USES.filter((u) => p.codes.some((c) => c.id === u.codeId));
const wasUsed = (p: Prog) => p.codes.some((c) => c.used > 0) || usesOf(p).length > 0;
const detail = (p: Prog): Obj => ({
  program: view(p),
  ...(p.maxUses === null ? {} : { remainingUses: left(p) }),
  // Như máy chủ thật (queries.DeliveredGoods): tiền hàng sau giảm, không cộng phí ship.
  revenue: sum(
    usesOf(p)
      .filter((u) => u.releasedAt === undefined && u.delivered())
      .map((u) => num(u.order.grandTotal) - num(u.order.shippingFee)),
  ),
  lockedAfterUse: wasUsed(p),
});
const codeState = (p: Prog, c: Code) =>
  !c.active ? "cancelled" : spent(p, c) ? "used" : c.givenAt !== undefined ? "given" : "new";
function codeView(p: Prog, c: Code): Obj {
  const last = USES.find((u) => u.codeId === c.id && u.releasedAt === undefined);
  return {
    id: c.id,
    code: c.code,
    name: p.name,
    discountKind: p.discountKind,
    value: p.value,
    ...(p.maxDiscount === null ? {} : { maxDiscount: p.maxDiscount }),
    minSubtotal: p.minSubtotal,
    channels: [],
    ...(p.maxUses === null ? {} : { maxUses: p.maxUses, remainingUses: Math.max(0, p.maxUses - c.used) }),
    usedCount: c.used,
    releaseOnCancel: true,
    validFrom: new Date(p.validFrom).toISOString(),
    validTo: new Date(p.validTo).toISOString(),
    status: c.active ? "active" : "disabled",
    bound: false,
    ...(c.givenAt === undefined ? {} : { givenAt: c.givenAt }),
    ...(last === undefined ? {} : { usedOrderCode: last.order.code, usedOrderId: last.order.id }),
    createdAt: new Date(p.validFrom).toISOString(),
    version: p.version,
    codeState: codeState(p, c),
  };
}

/** Bỏ dấu, chữ thường, để tìm không dấu. */
const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gu, "d").replace(/Đ/gu, "D").toLowerCase();
function page<T>(all: readonly T[], q: URLSearchParams): { items: T[]; nextCursor?: string } {
  const at = Number(q.get("cursor") ?? "0");
  const limit = Number(q.get("limit") ?? "50");
  const next = at + limit;
  return { items: all.slice(at, next), ...(next < all.length ? { nextCursor: String(next) } : {}) };
}

// ---- Dùng từ fakeDon.ts
const find = (code: string) => {
  for (const p of PROGRAMS) {
    const c = p.codes.find((x) => x.code.toUpperCase() === code.trim().toUpperCase());
    if (c !== undefined) return { p, c };
  }
  return undefined;
};
/** Như promotion.Evaluate của máy chủ. `keep`: đơn đang giữ một lượt của chính mã này. */
export function checkCode(
  code: string,
  base: number,
  keep = false,
): { ok: boolean; discount: number; reason?: string } {
  const no = (reason: string) => ({ ok: false, discount: 0, reason });
  const hit = find(code);
  if (hit === undefined) return no("not_found");
  const { p, c } = hit;
  if (!keep) {
    if (!p.active || !c.active) return no("disabled");
    if (Date.now() < p.validFrom) return no("not_started");
    if (Date.now() >= p.validTo) return no("expired");
    if (spent(p, c)) return no("exhausted");
  }
  if (base < p.minSubtotal) return no("min_subtotal");
  const raw = p.discountKind === "fixed" ? p.value : Math.floor((base * p.value) / 10_000);
  const discount = Math.min(raw, base, p.discountKind === "percent" ? (p.maxDiscount ?? raw) : raw);
  return discount > 0 ? { ok: true, discount } : no("zero_discount");
}
/** Đơn dùng mã: tính một lượt. Đơn đang giữ lượt của chính mã đó thì chỉ sửa số tiền giảm. */
export function takeCode(code: string, order: Obj, discount: number, delivered: () => boolean): void {
  const hit = find(code);
  const held = USES.find((u) => u.order === order && u.releasedAt === undefined);
  if (held !== undefined) {
    if (held.codeId === hit?.c.id) {
      held.discount = discount;
      return;
    }
    releaseCode(order);
  }
  if (hit === undefined) return;
  hit.c.used += 1;
  USES.unshift({ id: newId(), codeId: hit.c.id, order, discount, createdAt: str(order.createdAt), delivered });
}
/** Đơn hủy hoặc bỏ mã: trả lại lượt. */
export function releaseCode(order: Obj): void {
  const held = USES.find((u) => u.order === order && u.releasedAt === undefined);
  if (held === undefined) return;
  held.releasedAt = new Date().toISOString();
  for (const p of PROGRAMS) for (const c of p.codes) if (c.id === held.codeId) c.used = Math.max(0, c.used - 1);
}

// ---- Ghi
function create(kind: "coupon" | "batch", b: Obj): Reply {
  if (str(b.name).toLowerCase() === "mất mạng") return err(503, "retry_later");
  const typed = kind === "coupon" ? [str(b.code)] : Array.isArray(b.codes) ? b.codes.map((x) => str(x)) : undefined;
  const taken = (typed ?? []).filter((c) => find(c) !== undefined);
  if (taken.length > 0) return err(409, "code_taken", { codes: taken.slice(0, 20) });
  const prefix = str(b.prefix);
  // Đợt mã: điều kiện nằm trong `template`, như CreateCouponBatchRequest.
  const t: Obj = kind === "batch" && typeof b.template === "object" ? { ...b.template } : b;
  const p = prog(
    {
      kind,
      name: str(b.name),
      prefix,
      discountKind: t.discountKind === "percent" ? "percent" : "fixed",
      value: num(t.value),
      maxDiscount: typeof t.maxDiscount === "number" ? t.maxDiscount : null,
      minSubtotal: num(t.minSubtotal),
      validFrom: Date.parse(str(t.validFrom)),
      validTo: Date.parse(str(t.validTo)),
      active: b.status !== "disabled",
      maxUses: num(t.maxUses, 1),
    },
    typed ?? num(b.quantity, 1),
  );
  PROGRAMS.unshift(p);
  return ok(
    kind === "coupon" ? codeView(p, p.codes[0] ?? { id: p.id, code: "", used: 0, active: true }) : view(p),
    201,
  );
}
function update(p: Prog, b: Obj): Reply {
  if (p.purpose !== "manual") return err(409, "batch_managed_by_website");
  if (b.version !== p.version) return err(409, "version_conflict");
  const locked = ["discountKind", "value", "maxDiscount", "minSubtotal", "validFrom"];
  if (wasUsed(p) && locked.some((k) => k in b)) return err(409, "coupon_locked_after_use");
  if (typeof b.maxUses === "number" && p.codes.some((c) => c.used > num(b.maxUses))) {
    return err(422, "max_uses_below_used");
  }
  if (typeof b.name === "string") p.name = b.name;
  if (typeof b.maxUses === "number") p.maxUses = b.maxUses;
  if (typeof b.validFrom === "string") p.validFrom = Date.parse(b.validFrom);
  if (typeof b.validTo === "string") p.validTo = Date.parse(b.validTo);
  if (b.discountKind === "percent" || b.discountKind === "fixed") p.discountKind = b.discountKind;
  if (typeof b.value === "number") p.value = b.value;
  if (typeof b.minSubtotal === "number") p.minSubtotal = b.minSubtotal;
  if ("maxDiscount" in b) p.maxDiscount = typeof b.maxDiscount === "number" ? b.maxDiscount : null;
  if (b.status === "disabled" && p.active) {
    p.active = false;
    for (const c of p.codes) if (c.active) Object.assign(c, { active: false, offByBatch: true });
  }
  if (b.status === "active" && !p.active) {
    p.active = true;
    for (const c of p.codes)
      if (c.offByBatch === true || p.kind === "coupon") Object.assign(c, { active: true, offByBatch: false });
  }
  p.version += 1;
  return ok(detail(p));
}
function remove(p: Prog): Reply {
  if (p.purpose !== "manual") return err(409, "batch_managed_by_website");
  if (wasUsed(p) || p.codes.some((c) => c.givenAt !== undefined)) return err(409, "coupon_locked_after_use");
  PROGRAMS.splice(PROGRAMS.indexOf(p), 1);
  return ok(undefined, 204);
}

type Answer = (method: string, url: URL, body: Obj) => Reply | undefined;
/** Gửi lại cùng khóa thì nhận lại đúng kết quả cũ, như máy chủ. */
export function onceByKey(answer: Answer) {
  const done = new Map<string, Reply>();
  return (method: string, url: URL, body: Obj, key: string | undefined): Reply | undefined => {
    const old = key === undefined ? undefined : done.get(key);
    if (old !== undefined) return old;
    const r = answer(method, url, body);
    if (key !== undefined && r !== undefined && r.status < 500) done.set(key, r);
    return r;
  };
}
/** Trả lời giả cho các đường của Khuyến mãi; undefined: đường khác. */
export const khuyenMaiGia = onceByKey(answer);
function answer(method: string, url: URL, body: Obj): Reply | undefined {
  const path = url.pathname.replace("/api/v1", "");
  const q = url.searchParams;
  switch (`${method} ${path}`) {
    case "GET /promotion/programs": {
      const [name, code] = [fold(q.get("q") ?? ""), (q.get("code") ?? "").toUpperCase()];
      const day = q.get("day");
      const at = day === null ? null : Date.parse(`${day}T00:00:00+07:00`);
      const rows = PROGRAMS.filter(
        (p) =>
          (q.get("state") === null || stateOf(p) === q.get("state")) &&
          fold(p.name).includes(name) &&
          (code === "" ||
            p.id === code.toLowerCase() ||
            (p.prefix !== "" && p.prefix.startsWith(code)) ||
            p.codes.some((c) => c.code.toUpperCase().startsWith(code))) &&
          (at === null || (p.validFrom < at + DAY && p.validTo > at)),
      );
      const out = page(rows, q);
      return ok({ ...out, items: out.items.map(view) });
    }
    case "GET /promotion/programs/counts": {
      const n: Record<string, number> = { all: PROGRAMS.length, running: 0, upcoming: 0, disabled: 0, ended: 0 };
      for (const p of PROGRAMS) n[stateOf(p)] = (n[stateOf(p)] ?? 0) + 1;
      return ok(n);
    }
    case "GET /coupons": {
      const p = PROGRAMS.find((x) => x.id === q.get("batchId"));
      if (p === undefined) return ok({ items: [] });
      const text = (q.get("q") ?? "").toUpperCase();
      const state = q.get("codeState");
      const out = page(
        p.codes.filter((c) => c.code.toUpperCase().includes(text) && (state === null || codeState(p, c) === state)),
        q,
      );
      return ok({ ...out, items: out.items.map((c) => codeView(p, c)) });
    }
    case "POST /coupons":
      return create("coupon", body);
    case "POST /coupon-batches":
      return create("batch", body);
  }
  const used = /^\/coupons\/([^/]+)\/redemptions$/u.exec(path);
  if (used !== null && method === "GET") {
    return ok(
      page(
        USES.filter((u) => u.codeId === used[1]).map((u) => ({
          id: u.id,
          orderId: u.order.id,
          orderCode: u.order.code,
          discount: u.discount,
          status: u.releasedAt === undefined ? "active" : "released",
          createdAt: u.createdAt,
          ...(u.releasedAt === undefined ? {} : { releasedAt: u.releasedAt }),
        })),
        q,
      ),
    );
  }
  const one = /^\/(?:promotion\/programs\/(?:coupon|batch)|coupons|coupon-batches)\/([^/]+)$/u.exec(path);
  if (one === null) return undefined;
  const p = PROGRAMS.find((x) => x.id === one[1]);
  if (p === undefined) return err(404, "not_found");
  if (method === "GET") return ok(detail(p));
  if (method === "PATCH") return update(p, body);
  return method === "DELETE" ? remove(p) : undefined;
}
