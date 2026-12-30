// Tích điểm giả cho dev:gia (docs/plan/tich-diem.md): cài đặt, 5 hạng, điểm và sổ điểm của từng khách, đúng đường đề
// xuất ở src/shared/loyalty.ts. Sống trong bộ nhớ: khởi động lại dev server thì về số ban đầu.
// Khách để xem ca khó (theo thứ tự ở Danh sách khách hàng, hồ sơ "thuong"):
//   KH1001: 99 điểm (chưa đủ 100 để tiêu) · KH1010: hạng cao nhất, sổ điểm dài hơn một trang ·
//   KH1012: tên dài · KH1004: có dòng "Còn thiếu điểm" · khách chưa có đơn giao thành công: chưa có hạng, 0 điểm.
// Thử lỗi:
//   Cài đặt: lưu tỷ lệ tích 11.000 → người khác vừa sửa (409); 12.000 → máy chủ bận (503).
//   Cấp độ: lưu hệ số 9,9 → người khác vừa sửa (409).
//   Tặng/trừ điểm: lý do có chữ "mất mạng" → máy chủ không trả lời.
import { ago, errOf, ok, uuid, type Reply } from "./reply.ts";

type Obj = Record<string, unknown>;
type Answer = Reply | { drop: true };

export const LOYALTY_MANAGE = "promotion.loyalty.manage";
export const POINTS_ADJUST = "customer.points.adjust";

const err = errOf("tich-diem");
const int = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) ? v : Number.NaN);
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});

let settings = {
  enabled: true,
  earnUnit: 10_000,
  redeemValue: 100,
  minRedeem: 100,
  maxRedeemPct: 20,
  skipDiscounted: false,
  skipRedeemed: false,
  version: 2,
};
export const caiDatDiem = () => settings;

interface Level {
  id: string;
  position: number;
  name: string;
  minSpent: number;
  multiplierPct: number;
  version: number;
}
const LEVELS: Level[] = [
  ["Phổ thông", 0, 100],
  ["Bạc", 2_000_000, 150],
  ["Vàng", 5_000_000, 200],
  ["Kim cương", 10_000_000, 250],
  ["Private", 20_000_000, 300],
].map(([name, minSpent, multiplierPct], i) => ({
  id: uuid(0x80, i + 1),
  position: i + 1,
  name: String(name),
  minSpent: Number(minSpent),
  multiplierPct: Number(multiplierPct),
  version: 1,
}));

interface Entry {
  id: string;
  createdAt: string;
  kind: string;
  points: number;
  shortfall: number;
  balance: number;
  orderId?: string;
  orderCode?: string;
  cause?: string;
  reason?: string;
  actorName?: string;
}
interface Account {
  spent12m: number;
  delivered: number;
  balance: number;
  /** Hạng đang lưu; chỉ đổi khi "Cập nhật lại" hoặc có đơn giao thành công. */
  levelId: string | null;
  /** Mới nhất đứng đầu. */
  entries: Entry[];
}
const ACCOUNTS = new Map<string, Account>();
let entrySeq = 0;

function pickLevel(spent12m: number, delivered: number): Level | null {
  if (delivered <= 0) return null;
  return [...LEVELS].reverse().find((l) => l.minSpent <= spent12m) ?? null;
}

function push(a: Account, e: Omit<Entry, "id" | "balance" | "createdAt"> & { hoursAgo?: number }) {
  const { hoursAgo, ...rest } = e;
  a.balance += rest.points + rest.shortfall;
  entrySeq += 1;
  a.entries.unshift({
    ...rest,
    id: uuid(0x81, entrySeq),
    createdAt: hoursAgo === undefined ? new Date().toISOString() : ago(hoursAgo),
    balance: a.balance,
  });
}

/** fakeKhach gọi lúc dựng khách: i là thứ tự khách, để ra đúng các ca khó ghi ở đầu tệp. */
export function dangKyKhach(id: string, i: number, delivered: number) {
  if (ACCOUNTS.has(id)) return;
  // Tiền 12 tháng bịa riêng (không theo totalSpent của khách giả) để đủ cả 5 hạng.
  const spent12m = i === 10 ? 48_600_000 : delivered === 0 ? 0 : 900_000 + ((i * 1_370_000) % 14_000_000);
  const a: Account = {
    spent12m,
    delivered,
    balance: 0,
    levelId: pickLevel(spent12m, delivered)?.id ?? null,
    entries: [],
  };
  ACCOUNTS.set(id, a);
  if (delivered === 0) return;
  const order = (n: number) => ({ orderId: uuid(0x13, i * 10 + n), orderCode: `DH${String(880_000 + i * 10 + n)}` });
  if (i === 1) {
    push(a, { kind: "earn", points: 99, shortfall: 0, ...order(1), hoursAgo: 200 });
    return;
  }
  const rounds = i === 10 ? 24 : 1 + (i % 3);
  for (let n = 0; n < rounds; n += 1) {
    const h = (rounds - n) * 190 + i;
    push(a, { kind: "earn", points: 45 + ((i * 13 + n * 31) % 260), shortfall: 0, ...order(n), hoursAgo: h });
    if (n % 4 === 1 && a.balance >= 100) {
      push(a, { kind: "redeem", points: -100, shortfall: 0, ...order(n + 1), hoursAgo: h - 20 });
    }
    if (n % 6 === 3) {
      push(a, { kind: "earn_reversal", points: -30, shortfall: 0, cause: "returned", ...order(n), hoursAgo: h - 40 });
    }
    if (n % 9 === 5) {
      push(a, {
        kind: "redeem_release",
        points: 100,
        shortfall: 0,
        cause: "cancelled",
        ...order(n + 1),
        hoursAgo: h - 60,
      });
    }
  }
  if (i % 5 === 2) {
    push(a, {
      kind: "adjust",
      points: 200,
      shortfall: 0,
      reason: "Tặng khách quen dịp sinh nhật shop",
      actorName: "Chủ shop",
      hoursAgo: 30,
    });
  }
  if (i === 4) {
    // Khách đã tiêu hết điểm rồi đơn bị hoàn: trừ không đủ, số dư về 0, phần thiếu ghi lại.
    const take = a.balance + 50;
    push(a, {
      kind: "earn_reversal",
      points: -take,
      shortfall: 50,
      cause: "carrier_return",
      ...order(0),
      hoursAgo: 10,
    });
  }
}

function nextOf(a: Account) {
  const now = LEVELS.find((l) => l.id === a.levelId) ?? null;
  const next = LEVELS.find((l) => l.position === (now?.position ?? 0) + 1) ?? null;
  return {
    points: a.balance,
    level:
      now === null ? null : { id: now.id, name: now.name, position: now.position, multiplierPct: now.multiplierPct },
    spent12m: a.spent12m,
    spentToNextLevel: now === null || next === null ? null : Math.max(next.minSpent - a.spent12m, 0),
    nextLevelName: now === null || next === null ? null : next.name,
  };
}

/** Các trường điểm, hạng ghép vào khách (danh sách và chi tiết), như máy chủ sẽ trả ở listCustomers, getCustomer. */
export function diemCuaKhach(id: string) {
  const a = ACCOUNTS.get(id);
  return a === undefined
    ? { points: 0, level: null, spent12m: 0, spentToNextLevel: null, nextLevelName: null }
    : nextOf(a);
}
export const hangCuaKhach = (id: string) => ACCOUNTS.get(id)?.levelId ?? null;

/** Luật tiêu điểm của một đơn; trả mã lỗi như máy chủ sẽ trả, null là được. */
export function kiemTieuDiem(
  customerId: unknown,
  points: number,
  goodsAfterDiscounts: number,
  before = 0,
): Reply | null {
  if (points === 0) return null;
  const a = typeof customerId === "string" ? ACCOUNTS.get(customerId) : undefined;
  if (a === undefined || !(points > 0)) return err(422, "invalid_input");
  if (!settings.enabled) return err(409, "points_disabled");
  if (points < settings.minRedeem) return err(422, "points_below_min");
  const max = Math.floor((goodsAfterDiscounts * settings.maxRedeemPct) / 100 / settings.redeemValue);
  if (points > max)
    return { status: 422, body: { error: "points_over_limit", request_id: "gia-tich-diem", maxPoints: max } };
  if (points - before > a.balance) {
    const balance = a.balance + before;
    return { status: 409, body: { error: "points_insufficient", request_id: "gia-tich-diem", balance } };
  }
  return null;
}

/** Đặt số điểm tiêu của một đơn về đúng `points`: ghi phần chênh vào sổ. */
export function datTieuDiem(customerId: string, order: { id: string; code: string }, before: number, points: number) {
  const a = ACCOUNTS.get(customerId);
  if (a === undefined || before === points) return;
  const ref = { orderId: order.id, orderCode: order.code };
  if (points > before) push(a, { kind: "redeem", points: before - points, shortfall: 0, ...ref });
  else push(a, { kind: "redeem_release", points: before - points, shortfall: 0, cause: "cancelled", ...ref });
}

/** Đơn giao thành công: cộng điểm theo hạng tính gồm cả đơn này. */
export function congDiemDon(customerId: string, order: { id: string; code: string }, goodsNet: number): number {
  const a = ACCOUNTS.get(customerId);
  if (a === undefined || !settings.enabled) return 0;
  a.spent12m += goodsNet;
  a.delivered += 1;
  const level = pickLevel(a.spent12m, a.delivered);
  a.levelId = level?.id ?? null;
  const points = Math.floor((goodsNet * (level?.multiplierPct ?? 100)) / (settings.earnUnit * 100));
  if (points > 0) push(a, { kind: "earn", points, shortfall: 0, orderId: order.id, orderCode: order.code });
  return points;
}

function preview(body: Obj): Reply {
  const a = typeof body.customerId === "string" ? ACCOUNTS.get(body.customerId) : undefined;
  const goods = int(body.goodsAfterDiscounts);
  const redeemed = int(body.pointsRedeemed);
  if (Number.isNaN(goods) || goods < 0) return err(422, "invalid_input");
  const balance = a?.balance ?? 0;
  const byGoods = Math.floor((goods * settings.maxRedeemPct) / 100 / settings.redeemValue);
  const max = Math.min(balance, byGoods);
  const level = LEVELS.find((l) => l.id === a?.levelId) ?? null;
  const net = goods - (Number.isNaN(redeemed) ? 0 : redeemed) * settings.redeemValue;
  const skip = settings.skipRedeemed && redeemed > 0;
  return ok({
    enabled: settings.enabled,
    balance,
    maxPoints: max >= settings.minRedeem ? max : 0,
    value: settings.redeemValue,
    minRedeem: settings.minRedeem,
    pointsToEarn: skip || net <= 0 ? 0 : Math.floor((net * (level?.multiplierPct ?? 100)) / (settings.earnUnit * 100)),
    levelName: level?.name ?? null,
  });
}

function saveSettings(body: Obj): Reply {
  if (body.earnUnit === 12_000) return { status: 503, body: { error: "retry_later", request_id: "gia-tich-diem" } };
  if (body.earnUnit === 11_000 || body.version !== settings.version) {
    // Người khác vừa đổi: bản của họ có tỷ lệ tiêu khác.
    if (body.earnUnit === 11_000) settings = { ...settings, redeemValue: 120, version: settings.version + 1 };
    return err(409, "version_conflict");
  }
  const [earnUnit, redeemValue, minRedeem, pct] = [
    int(body.earnUnit),
    int(body.redeemValue),
    int(body.minRedeem),
    int(body.maxRedeemPct),
  ];
  const good =
    earnUnit >= 1000 &&
    earnUnit <= 10_000_000 &&
    redeemValue >= 1 &&
    redeemValue <= 100_000 &&
    minRedeem >= 1 &&
    minRedeem <= 1_000_000 &&
    pct >= 1 &&
    pct <= 100;
  if (!good) return err(422, "invalid_input");
  settings = {
    enabled: body.enabled === true,
    earnUnit,
    redeemValue,
    minRedeem,
    maxRedeemPct: pct,
    skipDiscounted: body.skipDiscounted === true,
    skipRedeemed: body.skipRedeemed === true,
    version: settings.version + 1,
  };
  return ok(settings);
}

const countOf = (levelId: string) => [...ACCOUNTS.values()].filter((a) => a.levelId === levelId).length;
const levelOut = (l: Level) => ({ ...l, customers: countOf(l.id) });
let recalcUntil = 0;

function saveLevel(id: string, body: Obj): Reply {
  const l = LEVELS.find((x) => x.id === id);
  if (l === undefined) return err(404, "not_found");
  if (body.multiplierPct === 990 || body.version !== l.version) {
    if (body.multiplierPct === 990) {
      l.multiplierPct += 10;
      l.version += 1;
    }
    return err(409, "version_conflict");
  }
  const name = body.name === undefined ? l.name : typeof body.name === "string" ? body.name.trim() : "";
  const minSpent = body.minSpent === undefined ? l.minSpent : int(body.minSpent);
  const pct = body.multiplierPct === undefined ? l.multiplierPct : int(body.multiplierPct);
  if (name === "" || name.length > 40 || !(pct >= 100 && pct <= 1000) || !(minSpent >= 0))
    return err(422, "invalid_input");
  if (l.position === 1 && minSpent !== 0) return err(422, "invalid_input");
  const below = LEVELS.find((x) => x.position === l.position - 1);
  const above = LEVELS.find((x) => x.position === l.position + 1);
  if ((below !== undefined && minSpent <= below.minSpent) || (above !== undefined && minSpent >= above.minSpent)) {
    return err(422, "level_order");
  }
  Object.assign(l, { name, minSpent, multiplierPct: pct, version: l.version + 1 });
  return ok(levelOut(l));
}

function recalc(): Reply {
  if (Date.now() < recalcUntil) return ok({ changed: null }, 202);
  recalcUntil = Date.now() + 4000;
  let changed = 0;
  for (const a of ACCOUNTS.values()) {
    const now = pickLevel(a.spent12m, a.delivered)?.id ?? null;
    if (now !== a.levelId) changed += 1;
    a.levelId = now;
  }
  return ok({ changed }, 202);
}

function adjust(id: string, body: Obj): Answer {
  const a = ACCOUNTS.get(id);
  if (a === undefined) return err(404, "not_found");
  const points = int(body.points);
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.toLowerCase().includes("mất mạng")) return { drop: true };
  if (Number.isNaN(points) || points === 0 || Math.abs(points) > 100_000 || reason === "" || reason.length > 200) {
    return err(422, "invalid_input");
  }
  if (a.balance + points < 0) {
    return { status: 409, body: { error: "points_insufficient", request_id: "gia-tich-diem", balance: a.balance } };
  }
  push(a, { kind: "adjust", points, shortfall: 0, reason, actorName: "Chủ shop" });
  return ok({ balance: a.balance });
}

function entries(id: string, url: URL): Reply {
  const a = ACCOUNTS.get(id);
  const all = a?.entries ?? [];
  const limit = Math.min(Number(url.searchParams.get("limit") ?? "20") || 20, 100);
  const from = Number(url.searchParams.get("cursor") ?? "0") || 0;
  const items = all.slice(from, from + limit);
  return ok({ items, ...(from + limit < all.length ? { nextCursor: String(from + limit) } : {}) });
}

const SEEN = new Map<string, Reply>();

/** Trả lời giả cho các đường tích điểm; undefined: đường khác. `perms`: quyền của tài khoản giả đang xem. */
export function tichDiemGia(
  method: string,
  url: URL,
  body: Obj,
  idem: string | undefined,
  perms: readonly string[],
): Answer | undefined {
  const path = url.pathname.replace("/api/v1", "");
  const point = /^\/customers\/([^/]+)\/(point-entries|points\/adjust)$/u.exec(path);
  const level = /^\/customer-levels(?:\/([^/]+))?$/u.exec(path);
  const mine = path === "/settings/loyalty" || path === "/orders/points-preview" || point !== null || level !== null;
  if (!mine) return undefined;
  const can = (p: string) => perms.includes(p);
  const once = (run: () => Answer): Answer => {
    const k = idem === undefined ? undefined : `${method} ${path} ${idem}`;
    const old = k === undefined ? undefined : SEEN.get(k);
    if (old !== undefined) return old;
    const r = run();
    if (k !== undefined && !("drop" in r) && r.status < 500 && r.status !== 409) SEEN.set(k, structuredClone(r));
    return r;
  };
  if (path === "/settings/loyalty") {
    if (method === "GET") return ok(settings);
    if (method !== "PUT") return err(404, "not_found");
    return can(LOYALTY_MANAGE) ? once(() => saveSettings(body)) : err(403, "forbidden");
  }
  if (path === "/orders/points-preview") return method === "POST" ? preview(body) : err(404, "not_found");
  if (level !== null) {
    if (method === "GET" && level[1] === undefined) {
      if (!can("customer.read")) return err(403, "forbidden");
      return ok({ items: [...LEVELS].reverse().map(levelOut), recalcRunning: Date.now() < recalcUntil });
    }
    if (!can(LOYALTY_MANAGE)) return err(403, "forbidden");
    if (method === "POST" && level[1] === "recalc") return once(recalc);
    if (method === "PATCH" && level[1] !== undefined) return once(() => saveLevel(level[1] ?? "", body));
    return err(404, "not_found");
  }
  const id = point?.[1] ?? "";
  if (point?.[2] === "point-entries") {
    if (method !== "GET") return err(404, "not_found");
    return can("customer.read") ? entries(id, url) : err(403, "forbidden");
  }
  if (method !== "POST") return err(404, "not_found");
  return can(POINTS_ADJUST) ? once(() => adjust(id, obj(body))) : err(403, "forbidden");
}

/** /me giả: hai quyền mới chưa có trong hợp đồng. Chủ shop có cả hai; Giám đốc có quyền cài đặt (để xem ca thiếu quyền tặng điểm). */
export function tichDiemGrants(body: unknown, account: string): unknown {
  if (typeof body !== "object" || body === null || !("grants" in body) || !Array.isArray(body.grants)) return body;
  const more = account === "chu" ? [LOYALTY_MANAGE, POINTS_ADJUST] : account === "giamdoc" ? [LOYALTY_MANAGE] : [];
  const grants: unknown[] = [
    ...body.grants.map((g: unknown) => g),
    ...more.map((permission) => ({ permission, scope: { type: "all", id: "" } })),
  ];
  return { ...body, grants };
}
export const quyenTichDiem = (account: string, perms: readonly string[]): string[] => [
  ...perms,
  ...(account === "chu" ? [LOYALTY_MANAGE, POINTS_ADJUST] : account === "giamdoc" ? [LOYALTY_MANAGE] : []),
];
