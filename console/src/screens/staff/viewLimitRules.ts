// Tính toán của tab Phân quyền xem dữ liệu: hộp Cài đặt nâng cao (15 nhóm của Nhanh) và số ngày được xem.
import type { ViewLimits } from "./pendingApi";

/** Tên đúng như hộp của Nhanh; nối với nhóm quyền bằng `key`. null: CRM chưa có nhóm này, dòng khóa. */
export const ADVANCED_GROUPS: readonly { key: string | null; name: string }[] = [
  { key: "stock_keeper", name: "Thủ kho" },
  { key: "stock_staff", name: "Nhân viên kho" },
  { key: "controller", name: "Kiểm soát viên" },
  { key: "reconciler", name: "Đối soát viên" },
  { key: "accounting", name: "Kế toán" },
  { key: "store_manager", name: "Cửa hàng trưởng" },
  { key: "cashier", name: "Nhân viên thu ngân" },
  { key: "purchaser", name: "Nhân viên thu mua" },
  { key: "shipper", name: "Nhân viên vận chuyển" },
  { key: "sales", name: "Nhân viên bán hàng" },
  { key: "cs_lead", name: "Trưởng nhóm CSKH" },
  { key: "cs", name: "Chăm sóc khách hàng" },
  { key: "vendor", name: "Nhà cung cấp" },
  { key: null, name: "Thành viên bình thường" },
  { key: null, name: "Nhập liệu website" },
];

export const TEXT_BAD_DAYS = "Nhập số ngày từ 1 đến 3.650, hoặc để trống";

/** Trống là không giới hạn ngày. */
export function parseDays(text: string): { ok: true; days: number | null } | { ok: false } {
  const t = text.trim();
  if (t === "") return { ok: true, days: null };
  const days = Number(t);
  return /^\d+$/u.test(t) && days >= 1 && days <= 3650 ? { ok: true, days } : { ok: false };
}

export interface AdvancedDraft {
  /** Ô "Mặc định ngày xem". */
  common: string;
  roles: Record<string, { on: boolean; days: string }>;
}

const text = (days: number | null) => (days === null ? "" : String(days));

export const draftOf = (l: ViewLimits): AdvancedDraft => ({
  common: text(l.ownOrdersDays),
  roles: Object.fromEntries(Object.entries(l.byRole).map(([k, r]) => [k, { on: r.on, days: text(r.days) }])),
});

/** Ô sai theo khóa nhóm; "" là ô Mặc định. */
export function errorsOf(draft: AdvancedDraft): Record<string, string> {
  const cells = [["", draft.common] as const, ...Object.entries(draft.roles).map(([k, r]) => [k, r.days] as const)];
  return Object.fromEntries(cells.filter(([, v]) => !parseDays(v).ok).map(([k]) => [k, TEXT_BAD_DAYS]));
}

/** null: còn ô sai. */
export function buildLimits(base: ViewLimits, draft: AdvancedDraft): ViewLimits | null {
  const common = parseDays(draft.common);
  if (!common.ok) return null;
  const byRole: ViewLimits["byRole"] = {};
  for (const [key, r] of Object.entries(draft.roles)) {
    const parsed = parseDays(r.days);
    if (!parsed.ok) return null;
    if (r.on || parsed.days !== null) byRole[key] = { on: r.on, days: parsed.days };
  }
  return { ...base, ownOrdersDays: common.days, byRole };
}
