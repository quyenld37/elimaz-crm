// Chữ, màu, tham số đường link và kiểm ô nhập của các màn CTV (plan docs/plan/ctv.md).
import type { AffiliateInput, AffiliateStatus, AffiliateTier } from "../../api";
import { cleanPhone, type Hue } from "../../shared/khung";

export const STATUS_TEXT: Readonly<Record<AffiliateStatus, string>> = {
  pending: "Chờ duyệt",
  active: "Đang hoạt động",
  suspended: "Tạm dừng",
  closed: "Đã đóng",
  rejected: "Từ chối",
};

export const STATUS_HUE: Readonly<Record<AffiliateStatus, Hue>> = {
  pending: "amber",
  active: "green",
  suspended: "gray",
  closed: "gray",
  rejected: "gray",
};

export const TIER_TEXT: Readonly<Record<AffiliateTier, string>> = {
  referrer: "Người giới thiệu",
  ctv: "CTV",
  koc: "KOC",
  strategic: "Đối tác chiến lược",
};

/** Nhóm chọn được; "Người giới thiệu" còn khóa. */
export const OPEN_TIERS = ["ctv", "koc", "strategic"] as const;

export const TABS: readonly { key: AffiliateStatus | "all"; text: string }[] = [
  { key: "all", text: "Tất cả" },
  { key: "pending", text: STATUS_TEXT.pending },
  { key: "active", text: STATUS_TEXT.active },
  { key: "suspended", text: STATUS_TEXT.suspended },
  { key: "closed", text: STATUS_TEXT.closed },
  { key: "rejected", text: STATUS_TEXT.rejected },
];

/** Tab, nhóm, ô Đã xóa nằm trên đường link; chữ tìm thì không. */
export function readUrl(sp: URLSearchParams) {
  return {
    tab: TABS.find((t) => t.key === sp.get("tab"))?.key ?? "all",
    tier: OPEN_TIERS.find((t) => t === sp.get("nhom")),
    erased: sp.get("da-xoa") === "1",
  };
}

export interface AffiliateDraft {
  fullName: string;
  phone: string;
  email: string;
  tier: AffiliateTier;
  channels: string;
}

export const EMPTY_DRAFT: AffiliateDraft = { fullName: "", phone: "", email: "", tier: "ctv", channels: "" };

const spaced = (s: string) => s.trim().replace(/\s+/gu, " ");

/** Cùng giới hạn với máy chủ (Input.normalize của module affiliate). */
export function validateAffiliate(d: AffiliateDraft): Partial<Record<keyof AffiliateDraft, string>> {
  const errors: Partial<Record<keyof AffiliateDraft, string>> = {};
  const name = Array.from(spaced(d.fullName)).length;
  if (name < 2 || name > 120) errors.fullName = "Nhập họ tên, từ 2 đến 120 chữ";
  if (!/^(?:\+84|84|0)[1-9]\d{8,9}$/u.test(cleanPhone(d.phone)))
    errors.phone = "Nhập đúng số điện thoại, VD: 0912 345 678";
  const email = d.email.trim();
  if (email !== "" && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u.test(email))
    errors.email = "Email chưa đúng, VD: ten@gmail.com";
  if (Array.from(d.channels.trim()).length > 1000) errors.channels = "Tối đa 1.000 ký tự";
  return errors;
}

export function buildCreate(d: AffiliateDraft): AffiliateInput {
  const email = d.email.trim();
  const channels = d.channels.trim();
  return {
    fullName: spaced(d.fullName),
    phone: cleanPhone(d.phone),
    tier: d.tier,
    ...(email === "" ? {} : { email }),
    ...(channels === "" ? {} : { channels }),
  };
}
