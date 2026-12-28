// Luật của tab Website (plan việc 13): câu theo trạng thái, thứ còn thiếu khi máy chủ chưa cho hiện, địa chỉ trang sản
// phẩm trên website.
import { ApiError } from "../../app/errors";
import { foldText } from "../../shared/foldText";
import type { SaleStatus } from "../../shared/productRows";

export const ON_WEB: Readonly<Record<SaleStatus, string>> = {
  draft: "Khách không thấy",
  active: "Khách thấy và mua được",
  out_of_stock: "Khách không mua được",
  discontinued: "Khách không mua được",
};

/** Chỗ cần sửa ở tab Thông tin cơ bản: khối mang data-block cùng tên. */
export type FixAt = "category" | "images" | "variants" | "attributes";
export interface Missing {
  text: string;
  at: FixAt;
}

const REASON: Readonly<Record<string, Missing>> = {
  no_variant: { text: "Chưa có màu, size nào đang bán", at: "variants" },
  no_price: { text: "Có sản phẩm con giá bán bằng 0", at: "variants" },
  no_image: { text: "Chưa có ảnh", at: "images" },
  image_processing: { text: "Ảnh đang xử lý, thử lại sau ít phút", at: "images" },
  no_category: { text: "Chưa chọn danh mục", at: "category" },
};
const ATTR = "missing_attr:";

/** Thứ còn thiếu theo lỗi not_ready_for_shelf; lỗi khác → null. */
export function missingOf(err: unknown, attributes: readonly { code: string; name: string }[] = []): Missing[] | null {
  if (!(err instanceof ApiError) || err.code !== "not_ready_for_shelf") return null;
  const { reasons } = err.details;
  return (Array.isArray(reasons) ? reasons : []).flatMap((r: unknown): Missing[] => {
    if (typeof r !== "string") return [];
    if (r.startsWith(ATTR)) {
      const code = r.slice(ATTR.length);
      return [{ text: `Chưa chọn ${attributes.find((a) => a.code === code)?.name ?? code}`, at: "attributes" }];
    }
    const known = Object.hasOwn(REASON, r) ? REASON[r] : undefined;
    return known === undefined ? [] : [known];
  });
}

/** Như slugify(s, 80) của website (src/features/text.ts). */
const slug = (s: string) =>
  foldText(s)
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "")
    .slice(0, 80);

/** Trang sản phẩm trên website: "<tên>-<mã>", cùng cách website đặt địa chỉ cho sản phẩm lấy từ CRM. */
export const productUrl = (domain: string, p: { name: string; code: string }) =>
  `https://${domain}/san-pham/${slug(p.name) || "san-pham"}-${slug(p.code)}`;
