// Luật thuần của màn Banner trang chủ.
// Hiện/ẩn và lý do do máy chủ tính; ở đây chỉ dựng chữ, đổi danh sách đang sửa
// và dựng thân HomeBanner theo loại. Máy chủ kiểm lại mọi luật (≤ 8 banner, độ dài chữ, ghim, ảnh, giờ).
import { moveTo } from "../../../shared/uploadRules";
import type { HomeBanner, HomeBannerHidden, HomeBannerKind, HomeBannerTheme } from "../../../api";

export const MAX_BANNERS = 8;
export const MAX_PINS = 3;
export const KICKER_MAX = 40;
export const TITLE_MAX = 60;
export const CTA_MAX = 30;
export const ALT_MAX = 120;
/** Ảnh nhận (mục đích web_banner): JPEG, PNG, WebP ≤ 8 MB. */
export const BANNER_ACCEPT = "image/jpeg,image/png,image/webp";
export const BANNER_MAX_BYTES = 8 << 20;

export const KINDS: readonly HomeBannerKind[] = ["campaign", "trending", "new", "category", "image"];
/** Tên ngắn (danh sách, ô "Loại banner mới"). */
export const KIND_TEXT: Readonly<Record<HomeBannerKind, string>> = {
  campaign: "Giảm giá",
  trending: "Xu hướng",
  new: "Hàng mới",
  category: "Danh mục",
  image: "Ảnh thiết kế",
};
/** Tên dài (ô "1. Loại banner" của form). */
export const KIND_LONG: Readonly<Record<HomeBannerKind, string>> = {
  campaign: "Chiến dịch giảm giá",
  trending: "Xu hướng (bán chạy 30 ngày)",
  new: "Hàng mới",
  category: "Danh mục",
  image: "Ảnh thiết kế sẵn",
};
export const THEMES: readonly HomeBannerTheme[] = ["auto", "red", "black", "light"];
export const THEME_TEXT: Readonly<Record<HomeBannerTheme, string>> = {
  auto: "Tự động",
  red: "Đỏ",
  black: "Đen",
  light: "Sáng",
};

/** 9 lý do ẩn. */
export const HIDDEN_TEXT: Readonly<Record<HomeBannerHidden, string>> = {
  disabled: "Đang tắt",
  scheduled: "Chưa tới giờ hiện",
  expired: "Đã hết thời gian hiện",
  "campaign-missing": "Chưa chọn chiến dịch, hoặc chiến dịch đã bị xóa",
  "campaign-not-running": "Chiến dịch chưa áp dụng (bản nháp, tạm dừng, chưa tới giờ hoặc hết hạn)",
  "category-missing": "Chưa chọn danh mục",
  "no-products": "Chưa có sản phẩm phù hợp để hiện",
  "image-missing": "Chưa tải ảnh, hoặc ảnh không còn trên máy chủ",
  "product-missing": "Sản phẩm liên kết không còn bán",
};

/** Banner mới của loại kind: bật; loại ảnh đích mặc định trang Ưu đãi. */
export function newBanner(kind: HomeBannerKind, id: string): HomeBanner {
  if (kind === "image") return { id, enabled: true, kind, linkKind: "offers", alt: "" };
  return { id, enabled: true, kind, theme: "auto" };
}

/** Đổi loại: giữ mã, bật/tắt, khung giờ; trường của loại cũ bỏ. */
export function changeKind(b: HomeBanner, kind: HomeBannerKind): HomeBanner {
  return {
    ...newBanner(kind, b.id),
    enabled: b.enabled,
    ...(b.startsAt === undefined ? {} : { startsAt: b.startsAt }),
    ...(b.endsAt === undefined ? {} : { endsAt: b.endsAt }),
  };
}

/** Dời banner ở vị trí i lên (-1) hay xuống (+1); ở mép thì giữ nguyên (moveTo kẹp vị trí). */
export function moveBanner<T>(xs: readonly T[], i: number, dir: -1 | 1): T[] {
  return moveTo(xs, i, Math.max(i + dir, 0));
}

const filled = (s: string | undefined): s is string => s !== undefined && s !== "";

function pick(b: HomeBanner): HomeBanner {
  const common: HomeBanner = {
    id: b.id,
    enabled: b.enabled,
    kind: b.kind,
  };
  const time = {
    ...(b.startsAt === undefined ? {} : { startsAt: b.startsAt }),
    ...(b.endsAt === undefined ? {} : { endsAt: b.endsAt }),
  };
  if (b.kind === "image") {
    return {
      ...common,
      ...(b.imageDesktop === undefined ? {} : { imageDesktop: b.imageDesktop }),
      ...(b.imageMobile === undefined ? {} : { imageMobile: b.imageMobile }),
      ...(filled(b.alt) ? { alt: b.alt } : {}),
      ...(b.linkKind === undefined ? {} : { linkKind: b.linkKind }),
      ...(b.linkKind === "offers" || b.linkId === undefined ? {} : { linkId: b.linkId }),
      ...time,
    };
  }
  return {
    ...common,
    ...(b.kind === "campaign" && b.campaignId !== undefined ? { campaignId: b.campaignId } : {}),
    ...(b.kind === "category" && b.categoryId !== undefined ? { categoryId: b.categoryId } : {}),
    ...(filled(b.kicker) ? { kicker: b.kicker } : {}),
    ...(filled(b.title) ? { title: b.title } : {}),
    ...(filled(b.cta) ? { cta: b.cta } : {}),
    theme: b.theme ?? "auto",
    ...(b.productIds === undefined || b.productIds.length === 0 ? {} : { productIds: [...b.productIds] }),
    ...time,
  };
}

/** Thân gửi saveBanners/previewBanners: chỉ trường của đúng loại, bỏ ô chữ rỗng. */
export function toRequest(bs: readonly HomeBanner[]): HomeBanner[] {
  return bs.map(pick);
}

/** Hai danh sách giống nhau theo thân gửi (để biết có thay đổi chưa lưu). */
export function sameBanners(a: readonly HomeBanner[], b: readonly HomeBanner[]): boolean {
  return JSON.stringify(toRequest(a)) === JSON.stringify(toRequest(b));
}

/** Ô bắt buộc còn thiếu, theo ô của form. Máy chủ từ chối cả danh sách khi một banner thiếu. */
export type BannerField = "campaign" | "category" | "image" | "alt" | "link" | "window";
export function bannerErrors(b: HomeBanner): Partial<Record<BannerField, string>> {
  const e: Partial<Record<BannerField, string>> = {};
  if (b.kind === "campaign" && !filled(b.campaignId)) e.campaign = "Chọn chiến dịch giảm giá";
  if (b.kind === "category" && !filled(b.categoryId)) e.category = "Chọn danh mục";
  if (b.kind === "image") {
    if (!filled(b.imageDesktop)) e.image = "Tải ảnh máy tính";
    if ((b.alt ?? "").trim() === "") e.alt = "Nhập mô tả ảnh";
    if (b.linkKind !== "offers" && !filled(b.linkId)) e.link = "Chọn nơi bấm vào sẽ tới";
  }
  if (b.startsAt !== undefined && b.endsAt !== undefined && Date.parse(b.endsAt) <= Date.parse(b.startsAt))
    e.window = "Giờ kết thúc phải sau giờ bắt đầu";
  return e;
}

/** Bỏ trống một ô: nơi bấm tới, khung giờ, một ảnh. */
export function clear(b: HomeBanner, what: "link" | "window" | Slot): HomeBanner {
  const x = { ...b };
  if (what === "link") delete x.linkId;
  if (what === "desktop") delete x.imageDesktop;
  if (what === "mobile") delete x.imageMobile;
  if (what === "window") {
    delete x.startsAt;
    delete x.endsAt;
  }
  return x;
}

export const BANNER_MIN_WIDTH = 600;
/** Kiểm ảnh ngay trên máy, trước khi tải lên. width: undefined khi trình duyệt không mở được ảnh. */
export function checkImage(f: { type: string; size: number }, width: number | undefined): string | null {
  if (!BANNER_ACCEPT.split(",").includes(f.type)) return "Loại ảnh không nhận, chọn JPEG, PNG hoặc WebP";
  if (f.size > BANNER_MAX_BYTES) return "Ảnh nặng hơn 8 MB. Nén lại rồi tải lên";
  if (width === undefined) return "Ảnh hỏng, không mở được";
  if (width < BANNER_MIN_WIDTH)
    return `Ảnh rộng ${String(width)} px, cần từ ${String(BANNER_MIN_WIDTH)} px. Xuất lại ảnh rồi tải lên`;
  return null;
}

/** Chữ website tự điền khi để trống (theo website đang chạy). */
export function autoText(b: HomeBanner, name: string | undefined): { kicker: string; title: string; cta: string } {
  switch (b.kind) {
    case "campaign":
      return { kicker: "Ưu đãi có hạn", title: name ?? "Tên chiến dịch", cta: "Mua ngay" };
    case "trending":
      return { kicker: "Xu hướng", title: "Top bán chạy", cta: "Xem bán chạy" };
    case "new":
      return { kicker: "Hàng mới về", title: "Mẫu mới, mỗi tuần", cta: "Xem hàng mới" };
    case "category":
      return {
        kicker: name ?? "Tên danh mục",
        title: name ?? "Tên danh mục",
        cta: `Xem ${(name ?? "danh mục").toLocaleLowerCase("vi")}`,
      };
    case "image":
      return { kicker: "", title: b.alt ?? "", cta: "" };
  }
}

export type Slot = "desktop" | "mobile";
/** Khung ảnh khuyên dùng và vùng an toàn (giữa) của mỗi ô ảnh. */
export const FRAME: Readonly<Record<Slot, { w: number; h: number; safe: number }>> = {
  desktop: { w: 2368, h: 600, safe: 1800 },
  mobile: { w: 1080, h: 640, safe: 900 },
};
const RATIO_TOLERANCE = 0.02;

/** Cảnh báo ảnh lệch tỉ lệ khung quá 2% (ảnh vẫn lưu được, website cắt phần thừa); đúng tỉ lệ → null. */
export function ratioWarning(w: number, h: number, slot: Slot): string | null {
  const f = FRAME[slot];
  const r = w / h / (f.w / f.h);
  if (Math.abs(r - 1) <= RATIO_TOLERANCE) return null;
  const cut = Math.round((r < 1 ? 1 - r : 1 - 1 / r) * 100);
  const where = r < 1 ? "ở trên và dưới" : "ở hai bên";
  return `khác tỉ lệ ${String(f.w)} × ${String(f.h)}: khoảng ${String(cut)}% ảnh ${where} sẽ bị cắt`;
}

/** Trạng thái một ô ảnh trên màn: đang tải, đang xử lý, sẵn sàng, bị từ chối (kèm câu), không còn. */
export interface ImageState {
  phase: "uploading" | "processing" | "ready" | "rejected" | "missing";
  message?: string;
}

const SLOT_TEXT: Readonly<Record<Slot, string>> = { desktop: "máy tính", mobile: "điện thoại" };

/**
 * Lý do nút Lưu khóa: quá 8 banner, ảnh đang tải, bị từ chối, không còn, banner thiếu ô bắt buộc; null khi lưu được.
 * Ảnh đang xử lý vẫn lưu được: banner tự hiện khi ảnh xong. state(b, ô) trả trạng thái ô ảnh (null khi ô trống).
 */
export function blockReason(
  bs: readonly HomeBanner[],
  state: (b: HomeBanner, slot: Slot) => ImageState | null,
): string | null {
  if (bs.length > MAX_BANNERS)
    return `Đang có ${String(bs.length)} banner, tối đa ${String(MAX_BANNERS)}. Xóa bớt rồi mới lưu được.`;
  for (const [i, b] of bs.entries()) {
    for (const slot of b.kind === "image" ? (["desktop", "mobile"] as const) : []) {
      const s = state(b, slot);
      const who = `Ảnh ${SLOT_TEXT[slot]} của banner ${String(i + 1)}`;
      if (s?.phase === "uploading") return `${who} đang tải lên, chờ xong mới lưu được.`;
      if (s?.phase === "rejected") return `${who} bị từ chối. Tải ảnh khác hoặc bỏ ảnh.`;
      if (s?.phase === "missing") return `${who} không còn trên máy chủ. Tải ảnh khác hoặc bỏ ảnh.`;
    }
    const lack = Object.values(bannerErrors(b))[0];
    if (lack !== undefined) return `Banner ${String(i + 1)} chưa đủ: ${lack}.`;
  }
  return null;
}

/** "Theo thời gian chiến dịch": chép giờ bắt đầu, kết thúc của chiến dịch (như admin cũ). */
export function campaignWindow(c: { startsAt: string; endsAt: string }): { startsAt: string; endsAt: string } {
  return { startsAt: c.startsAt, endsAt: c.endsAt };
}
