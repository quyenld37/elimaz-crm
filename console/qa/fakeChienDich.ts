// Chiến dịch giảm giá giả cho dev:gia: đủ năm trạng thái, thêm, sửa, xem trước, bật, tạm dừng, xóa trong bộ nhớ. Thử lỗi:
// tên "mất mạng" → 503; tên "người khác sửa" → lần ghi nào cũng báo có người vừa sửa.
import { CAMPAIGN, CATEGORIES, campaignPrice } from "./fakeDon.ts";
import { PRODUCTS, id } from "./fakeSanPhamList.ts";
import type { WebCampaign, WebCampaignInput, WebCampaignSample } from "../src/api/types.gen.ts";

type Obj = Record<string, unknown>;
interface Reply {
  status: number;
  body: unknown;
}
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const CAP = 50;
const ok = (body: unknown, status = 200): Reply => ({ status, body });
const err = (status: number, error: string): Reply => ({ status, body: { error, request_id: "gia-cd" } });
const at = (days: number) => new Date(Math.floor(Date.now() / HOUR) * HOUR + days * DAY).toISOString();
let seq = 0;

type Row = Omit<WebCampaign, "status">;
function row(c: Partial<Row> & Pick<Row, "name" | "percent">): Row {
  const i = seq++;
  const key = id(0xc1, i);
  const link = String(i + 1).padStart(8, "0");
  return {
    id: key,
    scope: "all",
    targetIds: [],
    allowCoupon: false,
    clearance: false,
    appliesTo: "web",
    startsAt: at(-1),
    endsAt: at(5),
    state: "enabled",
    revision: 1,
    linkKey: link,
    path: `/uu-dai/chien-dich-${link}`,
    url: `https://web.example.test/uu-dai/chien-dich-${link}`,
    revenue: 0,
    createdAt: at(-3),
    updatedAt: at(-1),
    ...c,
  };
}
const cat = (n: number) => CATEGORIES[n]?.id ?? "";
const product = (n: number) => PRODUCTS.filter((p) => p.status === "active")[n]?.id ?? "";
const ROWS: Row[] = [
  row({ name: "Cuối tuần giảm áo sơ mi", percent: 30, scope: "categories", targetIds: [cat(0)], revenue: 12_840_000 }),
  row({
    name: "Xả hàng cuối mùa: đầm dự tiệc, chân váy, sơ mi tơ gấm và toàn bộ mẫu đã qua hai mùa bán của ELIMAZ",
    percent: 50,
    scope: "categories",
    targetIds: [cat(1), cat(2), cat(3)],
    appliesTo: "all_orders",
    clearance: true,
    revenue: 1_234_567_000,
  }),
  row({ name: "Tết 2027", percent: 20, appliesTo: "all_orders", startsAt: at(20), endsAt: at(35) }),
  row({
    name: "Mừng khai trương",
    percent: 15,
    scope: "products",
    targetIds: [product(0), product(1)],
    state: "draft",
  }),
  row({
    name: "Giảm đầm công sở",
    percent: 25,
    scope: "categories",
    targetIds: [cat(3)],
    state: "paused",
    revision: 4,
  }),
  row({ name: "Danh mục chưa có hàng", percent: 10, scope: "categories", targetIds: [id(0xc2, 99)], state: "draft" }),
  row({ name: "Bản nháp đã quá hạn", percent: 10, state: "draft", startsAt: at(-9), endsAt: at(-2) }),
  row({ name: "Black Friday", percent: 40, startsAt: at(-33), endsAt: at(-28), revenue: 86_300_000 }),
  ...Array.from({ length: 52 }, (_, i) =>
    row({
      name: `Sale tuần ${String(52 - i)}`,
      percent: 10 + (i % 5) * 5,
      startsAt: at(-60 - i * 7),
      endsAt: at(-55 - i * 7),
    }),
  ),
];

function statusOf(c: Row): WebCampaign["status"] {
  if (c.state !== "enabled") return c.state;
  if (Date.now() >= Date.parse(c.endsAt)) return "ended";
  return Date.now() < Date.parse(c.startsAt) ? "scheduled" : "active";
}
const view = (c: Row): WebCampaign => ({ ...c, status: statusOf(c) });

/** Danh mục đã chọn và mọi danh mục con. */
function tree(ids: readonly string[]): ReadonlySet<string> {
  const all = new Set(ids);
  for (let grew = true; grew;) {
    grew = false;
    for (const c of CATEGORIES) {
      if ("parentId" in c && typeof c.parentId === "string" && all.has(c.parentId) && !all.has(c.id)) {
        all.add(c.id);
        grew = true;
      }
    }
  }
  return all;
}
const SELLING = PRODUCTS.filter((p) => p.status === "active");
/** Danh mục của sản phẩm giả lấy theo bộ danh mục của đơn giả, chia đều. */
const categoryOf = (pid: string) => cat(SELLING.findIndex((p) => p.id === pid) % CATEGORIES.length);
function covered(c: Pick<Row, "scope" | "targetIds">) {
  if (c.scope === "all") return SELLING;
  if (c.scope === "products") return SELLING.filter((p) => c.targetIds.includes(p.id));
  const cats = tree(c.targetIds);
  return SELLING.filter((p) => cats.has(categoryOf(p.id)));
}
/** Chiến dịch "Mọi đơn" đang chạy giảm nhiều nhất cho món. Món của đơn giả không có trong danh sách sản phẩm thì theo danh
 * mục chia đều theo mã. */
CAMPAIGN.of = (variantId, price) => {
  const p = SELLING.find((x) => x.variants.some((v) => v.id === variantId));
  const guess = cat(Number.parseInt(variantId.slice(-12), 16) % CATEGORIES.length);
  const hit = ROWS.filter((c) => statusOf(c) === "active" && c.appliesTo === "all_orders")
    .filter((c) =>
      p !== undefined
        ? covered(c).includes(p)
        : c.scope === "all" || (c.scope === "categories" && tree(c.targetIds).has(guess)),
    )
    .sort((a, b) => b.percent - a.percent)[0];
  if (hit === undefined) return undefined;
  const sale = Math.floor((price * (100 - hit.percent)) / 100_000) * 1000;
  return {
    id: hit.id,
    name: hit.name,
    percent: hit.percent,
    unitDiscount: price - sale,
    allowCoupon: hit.allowCoupon,
  };
};
const targetsOf = (kind: "product" | "category") =>
  kind === "product"
    ? SELLING.map((p) => ({ id: p.id, code: p.code, name: p.name }))
    : CATEGORIES.map((c) => ({
        id: c.id,
        code: c.slug,
        name: c.name,
        modelCount: covered({ scope: "categories", targetIds: [c.id] }).length,
      }));

function preview(c: Row) {
  const models = covered(c);
  const others = ROWS.filter(
    (o) => o.id !== c.id && o.state === "enabled" && o.startsAt < c.endsAt && o.endsAt > c.startsAt,
  );
  const taken = new Set(others.flatMap((o) => covered(o).map((p) => p.id)));
  const variants = models.flatMap((p) => p.variants.filter((v) => v.status === "active").map((v) => ({ p, v })));
  const step = Math.max(1, Math.floor(variants.length / 12));
  const samples: WebCampaignSample[] = variants
    .filter((_, i) => i % step === 0)
    .slice(0, 12)
    .map(({ p, v }) => ({
      productId: p.id,
      variantId: v.id,
      productName: p.name,
      sku: v.sku,
      listPrice: v.price,
      salePrice: Math.floor((v.price * (100 - c.percent)) / 100_000) * 1000,
    }));
  return {
    revision: c.revision,
    modelCount: models.length,
    variantCount: variants.length,
    overlapCount: models.filter((p) => taken.has(p.id)).length,
    samples,
  };
}

const inputOf = (b: Obj) => b as unknown as WebCampaignInput;
function apply(c: Row, b: WebCampaignInput): Row {
  return {
    ...c,
    ...b,
    targetIds: b.targetIds ?? [],
    allowCoupon: b.allowCoupon ?? false,
    clearance: b.clearance ?? false,
    appliesTo: b.appliesTo ?? "web",
    revision: c.revision + 1,
  };
}

const DONE = new Map<string, Reply>();
export function chienDichGia(method: string, url: URL, body: Obj, key: string | undefined): Reply | undefined {
  const old = key === undefined ? undefined : DONE.get(key);
  if (old !== undefined) return old;
  const r = answer(method, url, body);
  if (key !== undefined && r !== undefined && r.status < 500) DONE.set(key, r);
  return r;
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase();
function answer(method: string, url: URL, body: Obj): Reply | undefined {
  const path = url.pathname.replace("/api/v1", "");
  const q = url.searchParams;
  const start = Number(q.get("cursor") ?? "0");
  const limit = Number(q.get("limit") ?? "50");
  const page = (all: readonly unknown[]) =>
    ok({
      items: all.slice(start, start + limit),
      ...(start + limit < all.length ? { nextCursor: String(start + limit) } : {}),
    });
  const text = fold(q.get("q") ?? "");
  switch (`${method} ${path}`) {
    case "POST /orders/campaign-prices":
      return ok({ items: (body.variantIds as string[]).flatMap((v) => campaignPrice(v) ?? []) });
    case "GET /web-campaign-settings":
      return ok({ maxPercent: CAP });
    case "GET /web-campaign-targets":
      return page(
        targetsOf(q.get("kind") === "product" ? "product" : "category").filter(
          (t) => fold(t.name).includes(text) || fold(t.code).includes(text),
        ),
      );
    case "GET /web-campaigns":
      return page(
        ROWS.map(view).filter(
          (c) => fold(c.name).includes(text) && (q.get("status") === null || c.status === q.get("status")),
        ),
      );
    case "GET /web-campaigns/counts": {
      const n = { total: ROWS.length, draft: 0, paused: 0, scheduled: 0, active: 0, ended: 0 };
      for (const c of ROWS) n[statusOf(c)] += 1;
      return ok(n);
    }
    case "POST /web-campaigns": {
      const b = inputOf(body);
      if (b.name.toLowerCase() === "mất mạng") return err(503, "retry_later");
      if (b.percent > CAP) return err(422, "percent_too_high");
      const made = apply(row({ name: b.name, percent: b.percent, state: "draft", revision: 0 }), b);
      ROWS.unshift(made);
      return ok(view(made), 201);
    }
  }
  const [, cid, act = ""] = /^\/web-campaigns\/([^/]+)(?:\/(\w+))?$/u.exec(path) ?? [];
  if (cid === undefined) return undefined;
  const i = ROWS.findIndex((c) => c.id === cid);
  const c = ROWS[i];
  if (c === undefined) return err(404, "not_found");
  if (method === "GET") {
    const all = targetsOf(c.scope === "products" ? "product" : "category");
    return ok({
      ...view(c),
      targets: c.targetIds.flatMap((t) => all.find((x) => x.id === t) ?? []),
      bannerPositions: i === 0 ? [1, 3] : [],
    });
  }
  if (body.revision !== c.revision || c.name.toLowerCase() === "người khác sửa") return err(409, "version_conflict");
  if (act === "preview") return ok(preview(c));
  if (act === "state") {
    if (body.state === "enabled") {
      const now = preview(c);
      const seen = Object(body.preview) as Obj;
      if (seen.modelCount !== now.modelCount || seen.variantCount !== now.variantCount)
        return err(422, "preview_required");
    }
    const next: Row = { ...c, state: body.state === "enabled" ? "enabled" : "paused", revision: c.revision + 1 };
    ROWS[i] = next;
    return ok(view(next));
  }
  if (c.state === "enabled") return err(409, "campaign_running");
  if (act === "delete") {
    ROWS.splice(i, 1);
    return ok(undefined, 204);
  }
  const b = inputOf(Object(body.campaign) as Obj);
  if (b.percent > CAP) return err(422, "percent_too_high");
  const next = apply(c, b);
  ROWS[i] = next;
  return ok(view(next));
}
