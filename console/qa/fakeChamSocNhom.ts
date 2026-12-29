// Máy chủ giả của Chăm sóc khách đợt 2 (/api/v1/care/groups, /care/waits, /care/report): Nhóm khách, Tặng mã, Chờ hàng, Báo cáo. Luật theo
// docs/plan/cham-soc-khach.md việc 6–9. Thêm ?thu= trên đường link để xem ca khó: trong (chưa có gì), it (ít dữ liệu),
// loi (không tải được).
import type {
  CareGiftPreview,
  CareGiftRequest,
  CareGiftSkip,
  CareGroup,
  CareGroupRequest,
  CareKind,
  CareNamedCount,
  CareReport,
  CareReportRow,
  CareWait,
  CustomerListItem,
  TagCondition,
  VariantSearchHit,
} from "../src/api/index.ts";
import { ENOUGH, SKIP_TEXT, WAITS, discountText, inGroup } from "../src/screens/khach/cham-soc/groupRules.ts";
import { addSell, card, customers, flags, page, vipRuleOn } from "./fakeChamSoc.ts";
import { donGia, fold } from "./fakeDon.ts";
import { errOf, ok, uuid, type Reply } from "./reply.ts";

const fail = errOf("cs2");
const DAY = 86_400_000;
let seq = 0;

type Stored = Omit<CareGroup, "customerCount" | "revenueBp" | "version" | "usedBy">;
type SkipReason = CareGiftSkip["reason"];
/** Số lần sửa của từng nhóm. */
const versions = new Map<string, number>();
const versionOf = (id: string) => versions.get(id) ?? 1;
const cond = (field: TagCondition["field"], op: TagCondition["op"], value: number): TagCondition => ({
  field,
  op,
  value,
});
/** Năm nhóm gợi ý. Bản thật tắt hết tới khi chủ shop bật; ở đây bật sẵn ba nhóm để xem đủ hai kiểu dòng. */
const groups: Stored[] = [
  {
    id: uuid(0xc5, ++seq),
    name: "Mới",
    enabled: true,
    conditions: [
      cond("delivered_count", "gte", 1),
      cond("delivered_count", "lte", 1),
      cond("days_since_last_order", "lte", 30),
    ],
    discount: { kind: "percent", value: 5 },
  },
  {
    id: uuid(0xc5, ++seq),
    name: "Quen",
    enabled: true,
    conditions: [cond("delivered_count", "gte", 2), cond("days_since_last_order", "lte", 90)],
    discount: { kind: "percent", value: 8 },
  },
  {
    id: uuid(0xc5, ++seq),
    name: "VIP",
    enabled: true,
    conditions: [cond("total_spent", "gte", 2_000_000)],
    discount: { kind: "percent", value: 10 },
  },
  {
    id: uuid(0xc5, ++seq),
    name: "Sắp mất",
    enabled: false,
    conditions: [cond("delivered_count", "gte", 2), cond("days_since_last_order", "gte", 90)],
    discount: { kind: "amount", value: 50_000 },
  },
  {
    id: uuid(0xc5, ++seq),
    name: "Hay hoàn",
    enabled: false,
    conditions: [cond("returned_count", "gte", 2)],
    discount: { kind: "percent", value: 5 },
    noGift: true,
  },
];
/** Khách đang giữ mã chưa dùng, thêm vào ba khách đầu của mỗi nhóm. */
const coded = new Set<string>();
let waits: CareWait[] = [];

const members = (list: readonly TagCondition[]) => customers().filter((c) => inGroup(c.stats, list));

function shown(g: Stored): CareGroup {
  const all = customers().reduce((n, c) => n + c.stats.totalSpent, 0);
  const own = members(g.conditions);
  const spent = own.reduce((n, c) => n + c.stats.totalSpent, 0);
  return {
    ...g,
    version: versionOf(g.id),
    customerCount: own.length,
    revenueBp: all === 0 ? 0 : Math.round((spent * 10_000) / all),
    ...(g.name === "VIP" && vipRuleOn() ? { usedBy: "vip" as const } : {}),
  };
}

function split(g: Stored): { give: CustomerListItem[]; preview: CareGiftPreview } {
  const skipped = new Map<SkipReason, number>();
  const give = members(g.conditions).filter((c, i) => {
    const f = flags.get(c.id);
    const why: SkipReason | undefined =
      f?.doNotContact === true
        ? "do_not_contact"
        : f?.noAds === true
          ? "no_ads"
          : c.phones.length === 0
            ? "no_phone"
            : coded.has(`${g.id} ${c.id}`) || i < 3
              ? "has_code"
              : undefined;
    if (why !== undefined) skipped.set(why, (skipped.get(why) ?? 0) + 1);
    return why === undefined;
  });
  const reasons = Object.keys(SKIP_TEXT) as SkipReason[];
  return {
    give,
    preview: {
      give: give.length,
      skipped: reasons.flatMap((reason) => {
        const count = skipped.get(reason);
        return count === undefined ? [] : [{ reason, count }];
      }),
    },
  };
}

function variants(q: string): VariantSearchHit[] {
  const url = new URL(`http://gia/api/v1/catalog/variants/search?limit=100000&q=${encodeURIComponent(q)}`);
  return donGia("GET", url, {})?.body as VariantSearchHit[];
}
const itemName = (v: VariantSearchHit) => [v.productName, v.color, v.size].filter((x) => x !== "").join(" - ");

function seedWaits() {
  const people = customers();
  const items = variants("");
  waits = people.slice(0, 26).flatMap((c, i): CareWait[] => {
    const v = items[(i * 7) % items.length];
    if (v === undefined) return [];
    const status = i < 13 ? "waiting" : i < 18 ? "arrived" : i < 23 ? "told" : "bought";
    return [
      {
        id: uuid(0xc6, ++seq),
        customer: card(c),
        variantId: v.variantId,
        item: itemName(v),
        sku: v.sku,
        askedAt: new Date(Date.now() - (i + 0.3) * DAY).toISOString(),
        // Một món về rồi lại hết.
        available: status === "waiting" || i === 15 ? 0 : 1 + (i % 4),
        status,
      },
    ];
  });
}

const PRODUCTS = [
  {
    product: "Áo sơ mi lụa cổ nơ tay phồng",
    sizes: { S: 1, M: 7, L: 3 },
    reasons: { "Chật, rộng": 9, "Chất không ưng": 2 },
  },
  {
    product: "Quần ống rộng cạp cao vải tuyết mưa",
    sizes: { M: 2, L: 4 },
    reasons: { "Chật, rộng": 5, "Hàng lỗi": 1 },
  },
  { product: "Đầm hoa nhí dáng xòe", sizes: { S: 2, M: 1 }, reasons: { "Chất không ưng": 2, "Muốn đổi, trả": 1 } },
] as const;
const list = (o: Readonly<Record<string, number>>, k: number): CareNamedCount[] =>
  Object.entries(o).map(([name, n]) => ({ name, count: Math.ceil(n * k) }));

function report(days: number, trial: string): CareReport {
  if (trial === "trong")
    return { total: 0, onTime: { count: 0, of: 0 }, reached: { count: 0, of: 0 }, unhappy: [], rebuy: [] };
  const total = trial === "it" ? 7 : days * 6 + 5;
  const k = trial === "it" ? 0.1 : days / 30;
  const of = (share: number) => ({ count: Math.round(total * share), of: total });
  return {
    total,
    onTime: of(0.86),
    reached: of(0.62),
    unhappy: PRODUCTS.slice(0, trial === "it" ? 1 : 3).map((p) => {
      const sizes = list(p.sizes, k);
      return {
        product: p.product,
        count: sizes.reduce((n, x) => n + x.count, 0),
        sizes: sizes.sort((a, b) => b.count - a.count),
        reasons: list(p.reasons, k),
      };
    }),
    rebuy: [
      { kind: "ask", count: Math.round(total * 0.6 * 0.14), of: Math.round(total * 0.6) },
      { kind: "returned", count: 1, of: Math.min(ENOUGH - 8, total) },
      { kind: "unhappy", count: Math.round(total * 0.1 * 0.3), of: Math.round(total * 0.1) },
    ],
  };
}

function reportRows(days: number, what: string, which: string, trial: string): CareReportRow[] {
  const r = report(days, trial);
  const count =
    { total: r.total, late: r.onTime.of - r.onTime.count, missed: r.reached.of - r.reached.count }[what] ??
    (what === "unhappy"
      ? (r.unhappy.find((x) => x.product === which)?.count ?? 0)
      : (r.rebuy.find((x) => x.kind === which)?.count ?? 0));
  const people = customers();
  const kinds: CareKind[] = ["ask", "ask", "returned", "ask", "unhappy"];
  return Array.from({ length: Math.min(count, 50) }, (_, i): CareReportRow[] => {
    const c = people[(i * 3) % people.length];
    if (c === undefined) return [];
    const kind = what === "rebuy" ? (which as CareKind) : what === "unhappy" ? "unhappy" : (kinds[i % 5] ?? "ask");
    const more: Partial<CareReportRow> =
      what === "late"
        ? { contact: "reached", lateDays: i % 3 }
        : what === "rebuy"
          ? { contact: "reached", rebuyDays: 4 + (i % 20) }
          : what === "unhappy"
            ? { contact: "reached", reasonName: "Chật, rộng" }
            : what === "missed"
              ? { contact: i % 2 === 0 ? "no_answer" : "wrong_number" }
              : i % 3 === 0
                ? { contact: "no_answer" }
                : { contact: "reached", reasonName: "Hài lòng" };
    return [
      {
        id: uuid(0xc7, i + 1),
        customer: card(c),
        kind,
        at: new Date(Date.now() - ((i * days) / Math.max(count, 1)) * DAY).toISOString(),
        done: true,
        ...more,
      },
    ];
  }).flat();
}

const SEEN = new Map<string, Reply>();
type Obj = Record<string, unknown>;

/** undefined: đường khác. */
export function chamSocNhomGia(
  method: string,
  url: URL,
  body: Obj,
  idem: string | undefined,
  referer: string | undefined,
): Reply | undefined {
  const full = url.pathname.replace(/^\/api\/v1/u, "");
  // Danh sách khách lọc theo nhóm: API thật đã có tham số tagId.
  const tag = url.searchParams.get("tagId");
  if (method === "GET" && full === "/customers" && tag !== null) {
    const g = groups.find((x) => x.id === tag);
    const text = fold(url.searchParams.get("q") ?? "");
    const own = g === undefined ? [] : members(g.conditions);
    return ok(
      page(
        own.filter((c) => fold(`${c.fullName} ${c.phones.join(" ")}`).includes(text)),
        url.searchParams,
      ),
    );
  }
  if (!/^\/care\/(groups|group-preview|waits|report)(\/|$)/u.test(full)) return undefined;
  const path = full.slice("/care".length);
  if (waits.length === 0) seedWaits();
  const trial = new URL(referer ?? "/", "http://gia").searchParams.get("thu") ?? "";
  if (method === "GET") return trial === "loi" ? fail(500, "internal") : get(path, url.searchParams, trial);
  const key = `${method} ${path} ${idem ?? ""}`;
  const r = SEEN.get(key) ?? write(method, path, body);
  SEEN.set(key, structuredClone(r));
  return r;
}

function get(path: string, q: URLSearchParams, trial: string): Reply {
  const days = Number(q.get("days") ?? "30");
  const [, what = "", id = "", tail = ""] = path.split("/");
  switch (what) {
    case "groups": {
      if (tail === "gift") {
        const g = groups.find((x) => x.id === id);
        return g === undefined ? fail(404, "not_found") : ok(split(g).preview);
      }
      return ok({ items: trial === "trong" ? [] : groups.map(shown) });
    }
    case "group-preview":
      return ok({
        customerCount: members(
          q.getAll("conditions").map((x) => {
            const [field, op, value] = x.split(":");
            return { field, op, value: Number(value) } as TagCondition;
          }),
        ).length,
      });
    case "waits": {
      const text = fold(q.get("q") ?? "");
      const found = (trial === "trong" ? [] : waits).filter(
        (w) =>
          (q.get("status") === null || w.status === q.get("status")) &&
          fold(`${w.customer.name} ${w.customer.phone ?? ""} ${w.item} ${w.sku}`).includes(text),
      );
      // Đã về đứng đầu vì phải báo ngay; cùng trạng thái thì ai hỏi trước đứng trước.
      const order = ["arrived", ...WAITS.filter((s) => s !== "arrived")];
      found.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.askedAt.localeCompare(b.askedAt));
      return ok(page(found, q));
    }
    case "report":
      return ok(
        id === "rows"
          ? { items: reportRows(days, q.get("metric") ?? "", q.get("key") ?? "", trial) }
          : report(days, trial),
      );
    default:
      return fail(404, "not_found");
  }
}

function write(method: string, path: string, body: Obj): Reply {
  const [, what = "", id = "", tail = ""] = path.split("/");
  if (what === "waits") return writeWait(id, body);
  const at = groups.findIndex((g) => g.id === id);
  const g = groups[at];
  if (id !== "" && g === undefined) return fail(404, "not_found");
  if (g !== undefined && method === "DELETE") {
    if (shown(g).usedBy !== undefined) return fail(409, "tag_in_use");
    groups.splice(at, 1);
    return { status: 204, body: undefined };
  }
  if (g !== undefined && tail === "gift") {
    const { give, preview } = split(g);
    const gift = body as unknown as CareGiftRequest;
    if (give.length > gift.expected) return fail(409, "version_conflict");
    for (const c of give) {
      coded.add(`${g.id} ${c.id}`);
      const code = `${fold(g.name).replace(/\W/gu, "").toUpperCase()}${(++seq).toString(36).toUpperCase().padStart(4, "0")}`;
      addSell(c, `Báo mã cho khách: ${code}, giảm ${discountText(gift.discount)}, hạn ${String(gift.days)} ngày`);
    }
    return ok(preview);
  }
  const { version, ...input } = body as unknown as CareGroupRequest & { version?: number };
  const name = input.name.trim();
  if (groups.some((x) => x.id !== id && fold(x.name) === fold(name))) return fail(409, "already_exists");
  if (g !== undefined) {
    if (version !== versionOf(g.id)) return fail(409, "version_conflict");
    versions.set(g.id, version + 1);
    return ok(shown(Object.assign(g, { ...input, name })));
  }
  const made: Stored = { id: uuid(0xc5, ++seq), ...input, name };
  groups.push(made);
  return ok(shown(made));
}

function writeWait(id: string, body: Obj): Reply {
  if (id !== "") {
    waits = waits.filter((w) => w.id !== id);
    return { status: 204, body: undefined };
  }
  const people = customers();
  const c = people.find((x) => x.id === body.customerId) ?? people[0];
  const v = variants("").find((x) => x.variantId === body.variantId);
  if (c === undefined || v === undefined) return fail(422, "invalid_input");
  if (waits.some((w) => w.customer.id === c.id && w.variantId === v.variantId && w.status !== "bought"))
    return fail(409, "already_exists");
  const made: CareWait = {
    id: uuid(0xc6, ++seq),
    customer: card(c),
    variantId: v.variantId,
    item: itemName(v),
    sku: v.sku,
    askedAt: new Date().toISOString(),
    available: 0,
    status: "waiting",
  };
  waits.push(made);
  return ok(made);
}
