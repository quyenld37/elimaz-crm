// Luật thuần của mục Khóa kết nối (ADR-18). Máy chủ vẫn kiểm: quyền ngoài web.* → 422 permission_not_allowed_for_key.
import type { ServiceKey } from "../../../api";

export interface KeyPermission {
  /** Khóa quyền (identity.ServiceKeyPermissions, docs/quyen.md). */
  key: string;
  label: string;
  hint?: string;
  /** Tích sẵn khi tạo khóa. */
  byDefault: boolean;
}

/** Các quyền web.* khóa giữ được, đúng thứ tự của identity.ServiceKeyPermissions. */
export const KEY_PERMISSIONS: readonly KeyPermission[] = [
  {
    key: "web.catalog.read",
    label: "Đọc danh mục",
    hint: "Sản phẩm, giá, còn hàng, chiến dịch, banner, bộ phối, trạng thái nhận đơn",
    byDefault: true,
  },
  { key: "web.orders.create", label: "Tạo đơn web", byDefault: true },
  {
    key: "web.orders.read",
    label: "Tra đơn web",
    hint: "Trang đơn hàng của khách, yêu cầu và tin khách thấy",
    byDefault: true,
  },
  { key: "web.orders.cancel", label: "Khách hủy đơn web", byDefault: true },
  {
    key: "web.requests.write",
    label: "Gửi yêu cầu về đơn hàng",
    hint: "Kèm ảnh khách tải lên",
    byDefault: true,
  },
  {
    key: "web.coupons.issue",
    label: "Mã giảm giá và quà sinh nhật",
    hint: "Phát mã của website, đọc quà sinh nhật cần gửi",
    byDefault: true,
  },
  { key: "web.birthdays.write", label: "Đăng ký sinh nhật", byDefault: true },
  { key: "web.feedback.write", label: "Gửi góp ý của khách", byDefault: true },
  { key: "web.shipping.quote", label: "Báo phí giao hàng", byDefault: true },
  { key: "web.flash.buy", label: "Mua flash sale", hint: "Chỉ dùng khi bật flash sale (đợt 2)", byDefault: false },
  {
    key: "web.catalog.preview",
    label: "Xem sản phẩm nháp",
    hint: "Chỉ dùng cho website thử, không cấp cho website thật",
    byDefault: false,
  },
  {
    key: "web.affiliate.track",
    label: "Ghi lượt bấm link CTV",
    hint: "Đọc cấu hình chương trình CTV, tra mã giới thiệu",
    byDefault: true,
  },
  {
    key: "web.affiliate.portal",
    label: "Trang CTV của khách",
    hint: "Khách đăng ký làm CTV và xem trang CTV trên website",
    byDefault: true,
  },
];

/** Tên các quyền của khóa; quyền màn chưa biết thì ghi mã nguyên. */
export const permNames = (perms: readonly string[]): string[] =>
  perms.map((p) => KEY_PERMISSIONS.find((k) => k.key === p)?.label ?? p);

export const MAX_NAME = 80;

export function validateCreate(f: { name: string; perms: readonly string[] }): { name?: string; perms?: string } {
  const n = f.name.trim().length;
  return {
    ...(n < 1 ? { name: "Đặt tên cho khóa" } : n > MAX_NAME ? { name: `Tối đa ${String(MAX_NAME)} ký tự` } : {}),
    ...(f.perms.length === 0 ? { perms: "Chọn ít nhất một quyền" } : {}),
  };
}

/** Khóa còn hiệu lực đứng trước, mới tạo đứng trước. */
export const sortKeys = (keys: readonly ServiceKey[]): ServiceKey[] =>
  [...keys].sort(
    (a, b) =>
      Number(a.revokedAt !== undefined) - Number(b.revokedAt !== undefined) || b.createdAt.localeCompare(a.createdAt),
  );

const DAY_MS = 86_400_000;
/** Có nơi vừa dùng khóa này trong 24 giờ: thu hồi là website mất kết nối thật. */
export const usedRecently = (k: Pick<ServiceKey, "lastUsedAt">, now: number) =>
  k.lastUsedAt !== undefined && now - Date.parse(k.lastUsedAt) < DAY_MS;

/** Đầu khóa, để nhận ra khóa nào; không bao giờ có phần bí mật. */
export const prefixText = (k: Pick<ServiceKey, "keyPrefix">) => `ek_${k.keyPrefix}_…`;
