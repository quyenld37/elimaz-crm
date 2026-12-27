// Bộ phối giả cho màn Website, luật theo internal/modules/content/look_rules.go. Công tắc ghi ở fakeWebsite.ts.
import type { Look, LookList, LookPreview, LookStatus } from "../src/api/index.ts";
import type { FakeResult } from "./fakeApi.ts";
import { CATEGORIES } from "./fakeDanhMuc.ts";
import { PRODUCTS, type Product } from "./fakeSanPhamList.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const ok = (body: unknown): FakeResult => ({ status: 200, body });
const err = (status: number, error: string): FakeResult => ({ status, body: { error, request_id: "qa-7f3a2c" } });
const hex = (n: number, w: number) => n.toString(16).padStart(w, "0");
/** 8 chữ đầu khác nhau: link của bộ lấy theo đó. */
const lookId = (i: number) => `${hex(0x5a000000 + i, 8)}-0000-7000-8000-${hex(i, 12)}`;
const photoId = (product: number, i: number) => `0195f3b2-0000-7000-8000-a7${hex(product, 6)}${hex(i, 4)}`;

const PHOTOS = PRODUCTS.flatMap((p) => p.photo ?? []);
const onSale = (p: Product) => p.status === "active";
const inStock = (p: Product) => p.variants.some((v) => v.at.some((s) => s.available > 0));
/** Hàng đang bán, có ảnh. */
const GOOD = PRODUCTS.filter((p) => onSale(p) && inStock(p) && p.photo !== undefined);
const SOLD = PRODUCTS.find((p) => onSale(p) && !inStock(p));

function photosOf(p: Product): LookList["photos"] {
  const n = PRODUCTS.indexOf(p);
  if (p.photo === undefined) return [];
  return [p.photo, ...[1, 2].map((k) => PHOTOS[(n + k) % PHOTOS.length] ?? "")].map((url, i) => ({
    productId: p.id,
    fileId: photoId(n, i),
    position: i,
    ready: true,
    variants: [{ width: 800, format: "jpeg", url }],
  }));
}

const NAMES = [
  "Đi làm thứ hai",
  "Tiệc cuối năm",
  "Cà phê cuối tuần",
  "Họp phụ huynh",
  "Dạo phố chiều thu",
  "Du lịch biển xanh cát trắng",
];
function lookAt(i: number): Look {
  const items = Array.from({ length: (i % 3) + 1 }, (_, k) => GOOD[(i + k) % GOOD.length]).flatMap((p) => p ?? []);
  const uniq = [...new Set(items)];
  if (i === 2 && SOLD !== undefined) uniq[1] = SOLD;
  const first = uniq[0];
  return {
    id: lookId(i),
    onHome: i < 6,
    name: i < NAMES.length ? (NAMES[i] ?? "") : `Bộ phối số ${String(i + 1)}`,
    ...(i === 1
      ? {
          title: "Lên đồ đi tiệc cuối năm thật xinh mà vẫn ấm áp",
          headline: "Đầm nhung, áo khoác dạ",
          modelHeightCm: 165,
          modelSize: "S",
        }
      : {}),
    ...(i === 3 ? { startsAt: new Date(Date.now() + 5 * 86_400_000).toISOString() } : {}),
    photoFileId: first === undefined ? "" : photoId(PRODUCTS.indexOf(first), 0),
    items: uniq.map((p, k) => ({ productId: p.id, x: 45 + k * 8, y: 25 + k * 25 })),
  };
}

const state = {
  revision: 3,
  looks: Array.from({ length: 28 }, (_, i) => lookAt(i)),
  by: "Nguyễn Thu Quyên",
  at: new Date(Date.now() - 86_400_000).toISOString(),
};

const find = (id: string) => PRODUCTS.find((p) => p.id === id);
const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/giu, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
function statusOf(l: Look): LookStatus {
  const missing = l.items.find((i) => {
    const p = find(i.productId);
    return p === undefined || !onSale(p);
  });
  const sold = l.items.find((i) => {
    const p = find(i.productId);
    return p !== undefined && !inStock(p);
  });
  const photo = l.items.some((i) => {
    const p = find(i.productId);
    return p !== undefined && photosOf(p).some((f) => f.fileId === l.photoFileId);
  });
  const now = Date.now();
  const why: Pick<LookStatus, "reason" | "productId"> = !l.onHome
    ? { reason: "disabled" }
    : l.startsAt !== undefined && Date.parse(l.startsAt) > now
      ? { reason: "scheduled" }
      : l.endsAt !== undefined && Date.parse(l.endsAt) <= now
        ? { reason: "expired" }
        : missing !== undefined
          ? { reason: "product-missing", productId: missing.productId }
          : sold !== undefined
            ? { reason: "sold-out", productId: sold.productId }
            : photo
              ? {}
              : { reason: "photo-missing" };
  const linkKey = l.id.slice(0, 8);
  return {
    id: l.id,
    shown: why.reason === undefined,
    ...why,
    autoTitle: l.items.flatMap((i) => find(i.productId)?.name ?? []).join(" + "),
    linkKey,
    path: `/bo-phoi/${slug(l.name)}-${linkKey}`,
  };
}
function refs(ls: readonly Look[]): Pick<LookList, "products" | "photos"> {
  const of = [...new Set(ls.flatMap((l) => l.items.map((i) => i.productId)))].flatMap((id) => find(id) ?? []);
  return {
    products: of.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      categoryId: p.categoryId,
      onSale: onSale(p),
      inStock: inStock(p),
      colors: [...new Set(p.variants.map((v) => v.color))].filter((c) => c !== "").map((name) => ({ name })),
    })),
    photos: of.flatMap(photosOf),
  };
}
const list = (): LookList => ({
  revision: state.revision,
  ...(state.revision === 0 ? {} : { updatedByName: state.by, updatedAt: state.at }),
  looks: state.looks,
  statuses: state.looks.map(statusOf),
  ...refs(state.looks),
  categories: CATEGORIES.filter((c) => c.status === "active").map(({ id, name }) => ({ id, name })),
});

/** Lý do bộ chưa lưu được; mã lỗi như máy chủ. */
function wrong(l: Look): LookPreview["skipped"][number]["reason"] | undefined {
  if (
    l.name.trim() === "" ||
    l.name.length > 28 ||
    (l.modelHeightCm !== undefined && (l.modelHeightCm < 130 || l.modelHeightCm > 200))
  )
    return "invalid_look";
  if (l.startsAt !== undefined && l.endsAt !== undefined && l.endsAt <= l.startsAt) return "look_window_invalid";
  if (l.items.length === 0 || l.items.length > 3 || new Set(l.items.map((i) => i.productId)).size !== l.items.length)
    return "look_items_invalid";
  if (l.items.some((i) => i.x < 0 || i.x > 100 || i.y < 0 || i.y > 100)) return "look_dot_invalid";
  const { photos } = refs([l]);
  return photos.some((p) => p.fileId === l.photoFileId) ? undefined : "look_photo_invalid";
}
const isLook = (v: unknown): v is Look =>
  isObj(v) &&
  typeof v.id === "string" &&
  typeof v.onHome === "boolean" &&
  typeof v.name === "string" &&
  typeof v.photoFileId === "string" &&
  Array.isArray(v.items);

export function lookSwitch(body: Obj): void {
  if (typeof body.bophoi === "number")
    Object.assign(state, {
      revision: body.bophoi === 0 ? 0 : state.revision + 1,
      looks: Array.from({ length: body.bophoi }, (_, i) => lookAt(i)),
    });
  if (body.nguoikhac === "bophoi")
    Object.assign(state, {
      revision: state.revision + 1,
      looks: state.looks.map((l, i) => (i === 0 ? { ...l, name: "Linh vừa đổi tên" } : l)),
      by: "Trần Khánh Linh",
      at: new Date().toISOString(),
    });
}

export function lookCall(call: string, body: Obj, failSave: boolean): FakeResult | undefined {
  if (call === "GET /content/looks") return ok(list());
  const sent = Array.isArray(body.looks) ? body.looks.filter(isLook) : [];
  const preview = call === "POST /content/looks/preview";
  if (!preview && call !== "PUT /content/looks") return undefined;
  if (sent.length > 500) return err(422, "too_many_looks");
  if (sent.filter((l) => l.onHome).length > 6) return err(422, "too_many_home_looks");
  const bad = sent.flatMap((l) => {
    const reason = wrong(l);
    return reason === undefined ? [] : [{ id: l.id, reason }];
  });
  if (preview) {
    const skip = new Set(bad.map((b) => b.id));
    return ok({ skipped: bad, statuses: sent.filter((l) => !skip.has(l.id)).map(statusOf), ...refs(sent) });
  }
  if (failSave) return err(500, "internal");
  if (bad[0] !== undefined) return err(422, bad[0].reason);
  if (body.revision !== state.revision) return err(409, "version_conflict");
  Object.assign(state, { revision: state.revision + 1, looks: sent, by: "Chủ Shop Mẫu", at: new Date().toISOString() });
  return ok(list());
}
