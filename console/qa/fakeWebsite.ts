// Website giả cho hồ sơ "thuong" của dev:gia: danh sách website. Luật chặn theo máy chủ thật.
// Thử ca khác: POST /api/v1/gia/website {"hai": true} (thêm website thứ hai chỉ để thử khung), {"dalay": true} (website
// đã lấy dữ liệu từ CRM), {"rong": true} (không có website), {"loi": true} (mọi lời gọi báo lỗi), {"thieu": ["content.manage"]} (chủ thiếu
// các quyền này; [] là đủ lại).
//   {"banner": 0 | 1 | 8} số banner; {"nguoikhac": "banner" | "banner-moi"} người khác vừa sửa banner đầu, hay vừa thêm một
//   banner; {"bophoi": 0 | 6 | 500} số bộ phối; {"nguoikhac": "bophoi"} người khác vừa sửa bộ đầu; {"chiendich": false} chưa có chiến dịch; {"loiluu": true} lưu báo lỗi. Ảnh banner tải lên xử lý 5 giây mới xong.
//   {"hang": ["active", "auth_failed"]} các tài khoản hãng theo trạng thái, hai tài khoản đầu hiện trên website; {"nguoikhac": "hang" | "nhandon"}
//   người khác vừa lưu phí dự phòng, vừa đổi nhận đơn; {"nguoikhac": "caidat"} vừa đổi hotline và địa chỉ; {"trong": true} cài đặt
//   website trống; {"khoa": []} chưa có khóa kết nối nào.
import type { FakeResult } from "./fakeApi.ts";
import type { HomeBanner, HomeBannerHidden, HomeBannerList } from "../src/api/index.ts";
import { CATEGORIES, subtree } from "./fakeDanhMuc.ts";
import { PRODUCTS } from "./fakeSanPhamList.ts";
import { siteCall, siteSwitch } from "./fakeCaiDatWeb.ts";
import { lookCall, lookSwitch } from "./fakeBoPhoi.ts";
import { carrierCall, carrierSwitch, intakePaused } from "./fakeHangWeb.ts";

type Obj = Record<string, unknown>;
const uuid = (kind: number, i: number) =>
  `0195f3b2-0000-7000-8000-${kind.toString(16).padStart(2, "0")}${i.toString(16).padStart(10, "0")}`;
const ok = (body: unknown, status = 200): FakeResult => ({ status, body });
const err = (status: number, error: string): FakeResult => ({ status, body: { error, request_id: "qa-7f3a2c" } });

const view = { hai: false, dalay: false, rong: false, loi: false };
let missing: string[] = [];

/** /me: chủ có thêm website.manage (WS-4); bớt các quyền đang thử là thiếu. */
export function websiteGrants(body: unknown): unknown {
  if (typeof body !== "object" || body === null || !("grants" in body) || !Array.isArray(body.grants)) return body;
  const owner = "isOwner" in body && body.isOwner === true;
  const all: unknown[] = [
    ...body.grants.map((g: unknown) => g),
    ...(owner ? [{ permission: "website.manage", scope: { type: "all", id: "" } }] : []),
  ];
  return {
    ...body,
    grants: all.filter(
      (g) => !(typeof g === "object" && g !== null && "permission" in g && missing.includes(String(g.permission))),
    ),
  };
}

function sites() {
  if (view.rong) return [];
  const seen = view.dalay ? { lastSeenAt: new Date(Date.now() - 180_000).toISOString() } : {};
  return [
    {
      id: uuid(0xa1, 1),
      code: "elimaz",
      name: "ELIMAZ",
      domain: "elimaz.vn",
      blocks: ["banners", "looks", "carriers", "intake", "settings", "keys"],
      paused: intakePaused(),
      isDefault: true,
      ...seen,
    },
    ...(view.hai
      ? [
          {
            id: uuid(0xa1, 2),
            code: "gioi-thieu",
            name: "Website giới thiệu bộ sưu tập thời trang công sở xuân hè, chỉ để thử khung có tên rất dài",
            domain: "bo-suu-tap-thoi-trang-cong-so-xuan-he.vi-du-ten-mien-rat-dai.vn",
            blocks: ["banners", "keys"],
            paused: false,
            isDefault: false,
          },
        ]
      : []),
  ];
}

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
let failSave = false;

// ---- Banner (internal/modules/content/banners.go)
const CAMPAIGNS: HomeBannerList["campaigns"] = [
  ["Sale cuối năm toàn bộ đầm công sở và chân váy dự tiệc", 30, true, -3, 9],
  ["Black Friday", 20, false, -40, -30],
].map(([name, percent, running, from, to], i) => ({
  id: uuid(0xa3, i),
  name: String(name),
  percent: Number(percent),
  scope: "all" as const,
  state: "enabled" as const,
  startsAt: iso(Number(from)),
  endsAt: iso(Number(to)),
  targetIds: [],
  running: running === true,
}));
let campaigns = CAMPAIGNS;
const IMAGE = (n: number) => uuid(0xa4, n);
const picture = (w: number, h: number, text: string, fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${String(w)}" height="${String(h)}"><rect width="100%" height="100%" fill="${fill}"/><text x="50%" y="55%" text-anchor="middle" font-size="${String(h / 5)}" font-family="sans-serif">${text}</text></svg>`)}`;
const SAVED_IMAGES: HomeBannerList["images"] = [
  {
    fileId: IMAGE(1),
    status: "ready",
    deleted: false,
    desktop: picture(2368, 600, "Bộ sưu tập Thu Đông", "#e8d9c8"),
    width: 2368,
    height: 600,
  },
  {
    fileId: IMAGE(2),
    status: "ready",
    deleted: false,
    desktop: picture(1200, 900, "Ảnh lệch tỉ lệ", "#cfdcec"),
    width: 1200,
    height: 900,
  },
  { fileId: IMAGE(3), status: "rejected", deleted: false, rejectReason: "too_small" },
];
const BANNERS: HomeBanner[] = [
  {
    id: uuid(0xa2, 1),
    enabled: true,
    kind: "campaign",
    campaignId: uuid(0xa3, 0),
    theme: "auto",
    productIds: PRODUCTS.slice(0, 2).map((p) => p.id),
  },
  {
    id: uuid(0xa2, 2),
    enabled: true,
    kind: "image",
    imageDesktop: IMAGE(1),
    alt: "Bộ sưu tập Thu Đông 2026",
    linkKind: "offers",
  },
  { id: uuid(0xa2, 3), enabled: true, kind: "trending", theme: "black", startsAt: iso(3), endsAt: iso(10) },
  {
    id: uuid(0xa2, 4),
    enabled: false,
    kind: "new",
    theme: "light",
    kicker: "Hàng mới về đủ bốn mươi ký tự cho dài ra",
    title: "Váy đầm công sở thanh lịch mặc đi làm, đi tiệc cuối năm 2026",
    cta: "Xem ngay hàng mới trong tuần",
  },
  { id: uuid(0xa2, 5), enabled: true, kind: "category", categoryId: CATEGORIES[5]?.id ?? "", theme: "red" },
  { id: uuid(0xa2, 6), enabled: true, kind: "campaign", campaignId: uuid(0xa3, 1) },
  {
    id: uuid(0xa2, 7),
    enabled: true,
    kind: "image",
    imageDesktop: IMAGE(2),
    alt: "Ảnh lệch tỉ lệ",
    linkKind: "product",
    linkId: PRODUCTS[3]?.id ?? "",
  },
  { id: uuid(0xa2, 8), enabled: true, kind: "new", endsAt: iso(-1) },
];
const banners = { revision: 7, items: BANNERS.slice(0, 5), by: "Nguyễn Thu Quyên", at: iso(-1) };

const files = new Map<string, number>();
const fileStatus = (id: string) => {
  const at = files.get(id);
  return at === undefined ? undefined : Date.now() - at < 5000 ? "processing" : "ready";
};
function imageOf(fileId: string): HomeBannerList["images"][number] {
  const saved = SAVED_IMAGES.find((i) => i.fileId === fileId);
  if (saved !== undefined) return saved;
  const status = fileStatus(fileId) ?? "missing";
  const url = `/api/v1/gia/san-pham/anh/${fileId}`;
  return { fileId, status, deleted: false, ...(status === "ready" ? { desktop: url, desktopSmall: url } : {}) };
}
const windowReason = (b: { enabled: boolean; startsAt?: string; endsAt?: string }) => {
  if (!b.enabled) return "disabled" as const;
  if (b.startsAt !== undefined && Date.parse(b.startsAt) > Date.now()) return "scheduled" as const;
  return b.endsAt !== undefined && Date.parse(b.endsAt) <= Date.now() ? ("expired" as const) : undefined;
};
function bannerReason(b: HomeBanner): HomeBannerHidden | undefined {
  if (b.kind === "campaign") {
    const c = campaigns.find((x) => x.id === b.campaignId);
    if (c === undefined) return "campaign-missing";
    if (!c.running) return "campaign-not-running";
  }
  if (b.kind === "category" && !CATEGORIES.some((c) => c.id === b.categoryId)) return "category-missing";
  const w = windowReason(b);
  if (w !== undefined) return w;
  if (b.kind === "category" && !PRODUCTS.some((p) => subtree(b.categoryId ?? "").has(p.categoryId)))
    return "no-products";
  if (b.kind === "image") {
    if (imageOf(b.imageDesktop ?? "").status !== "ready") return "image-missing";
    if (b.linkKind === "product" && !PRODUCTS.some((p) => p.id === b.linkId && p.status === "active"))
      return "product-missing";
  }
  return undefined;
}
const bannerStatuses = (bs: readonly HomeBanner[]) =>
  bs.map((b) => {
    const reason = bannerReason(b);
    return { id: b.id, shown: reason === undefined, ...(reason === undefined ? {} : { reason }) };
  });
function bannerList(): HomeBannerList {
  const ids = new Set(banners.items.flatMap((b) => [...(b.productIds ?? []), b.linkId ?? ""]));
  return {
    revision: banners.revision,
    ...(banners.items.length === 0 && banners.revision === 0
      ? {}
      : { updatedByName: banners.by, updatedAt: banners.at }),
    banners: banners.items,
    statuses: bannerStatuses(banners.items),
    images: banners.items.flatMap((b) =>
      [b.imageDesktop, b.imageMobile].flatMap((i) => (i === undefined ? [] : [imageOf(i)])),
    ),
    campaigns,
    categories: CATEGORIES.filter((c) => c.status === "active").map(({ id, parentId, name }) => ({
      id,
      name,
      ...(parentId === undefined ? {} : { parentId }),
    })),
    products: PRODUCTS.filter((p) => ids.has(p.id) && p.status === "active").map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      categoryId: p.categoryId,
      showable: p.photo !== undefined,
    })),
  };
}
const isBanner = (v: unknown): v is HomeBanner =>
  isObj(v) && typeof v.id === "string" && typeof v.kind === "string" && typeof v.enabled === "boolean";
function bannerError(bs: readonly HomeBanner[]): string | undefined {
  if (bs.length > 8) return "invalid_input";
  for (const b of bs) {
    if ((b.kicker?.length ?? 0) > 40 || (b.title?.length ?? 0) > 60 || (b.cta?.length ?? 0) > 30)
      return "invalid_input";
    if ((b.productIds?.length ?? 0) > 3) return "too_many_pins";
    if (b.kind === "campaign" && b.campaignId === undefined) return "invalid_input";
    if (b.kind === "category" && b.categoryId === undefined) return "invalid_input";
    if (
      b.kind === "image" &&
      (b.imageDesktop === undefined || (b.alt ?? "") === "" || (b.linkKind !== "offers" && b.linkId === undefined))
    )
      return "banner_image_required";
    if (b.startsAt !== undefined && b.endsAt !== undefined && b.endsAt <= b.startsAt) return "banner_window_invalid";
  }
  return undefined;
}
function bannerCall(call: string, body: Obj): FakeResult | undefined {
  if (call === "GET /content/banners") return ok(bannerList());
  const sent = Array.isArray(body.banners) ? body.banners.filter(isBanner) : [];
  const wrong = bannerError(sent);
  if (call === "POST /content/banners/preview")
    return wrong === undefined ? ok({ statuses: bannerStatuses(sent) }) : err(422, wrong);
  if (call !== "PUT /content/banners") return undefined;
  if (failSave) return err(500, "internal");
  if (wrong !== undefined) return err(422, wrong);
  if (body.revision !== banners.revision) return err(409, "version_conflict");
  Object.assign(banners, { revision: banners.revision + 1, items: sent, by: "Chủ Shop Mẫu", at: iso(0) });
  return ok(bannerList());
}
/** Người khác vừa lưu danh sách banner. */
function otherBanner(add: boolean) {
  const [first, ...rest] = banners.items;
  const items = add
    ? [
        ...banners.items,
        { id: crypto.randomUUID(), enabled: true, kind: "new" as const, title: "Banner Linh vừa thêm" },
      ]
    : first === undefined
      ? []
      : [{ ...first, title: "Tiêu đề Linh vừa sửa" }, ...rest];
  Object.assign(banners, { revision: banners.revision + 1, items, by: "Trần Khánh Linh", at: iso(0) });
}

/** Trả lời giả cho các đường của module Website; undefined: đường khác. */
export function websiteGia(method: string, url: URL, body: Obj): FakeResult | undefined {
  const path = url.pathname.replace("/api/v1", "");
  if (path === "/gia/website") {
    for (const k of ["hai", "dalay", "rong", "loi"] as const) if (typeof body[k] === "boolean") view[k] = body[k];
    if (Array.isArray(body.thieu)) missing = body.thieu.map(String);
    if (typeof body.banner === "number")
      Object.assign(banners, {
        revision: body.banner === 0 ? 0 : banners.revision + 1,
        items: BANNERS.slice(0, body.banner),
      });
    if (typeof body.chiendich === "boolean") campaigns = body.chiendich ? CAMPAIGNS : [];
    if (typeof body.loiluu === "boolean") failSave = body.loiluu;
    if (body.nguoikhac === "banner" || body.nguoikhac === "banner-moi") otherBanner(body.nguoikhac === "banner-moi");
    lookSwitch(body);
    carrierSwitch(body);
    siteSwitch(body);
    return ok({ ...view, thieu: missing });
  }
  if (view.loi) return err(500, "internal");
  if (path === "/websites" && method === "GET") return ok({ items: sites() });
  const file = /^\/files\/([^/]+)(\/complete)?$/u.exec(path);
  if (file !== null && file[1] !== "uploads") {
    const id = file[1] ?? "";
    if (file[2] !== undefined) files.set(id, Date.now());
    const status = fileStatus(id);
    return status === undefined ? err(404, "not_found") : ok({ id, purpose: "web_banner", status, variants: [] });
  }
  const call = `${method} ${path}`;
  return (
    bannerCall(call, body) ??
    lookCall(call, body, failSave) ??
    carrierCall(call, body, failSave) ??
    siteCall(call, body, failSave)
  );
}
