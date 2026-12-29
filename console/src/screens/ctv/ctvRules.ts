// Chữ, màu, tham số đường link và kiểm ô nhập của các màn CTV (plan docs/plan/ctv.md).
import type {
  Affiliate,
  AffiliateDetail,
  AffiliateInput,
  AffiliateStatus,
  AffiliateTier,
  LedgerEntry,
  UpdateAffiliateRequest,
  VerifyIdentityRequest,
  StaffPayoutProfile,
} from "../../api";
import { cleanPhone, parseMoney, type Hue } from "../../shared/khung";
import { longReasonError } from "./requestRules";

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
    tab: TABS.find((t) => t.key === sp.get("trang-thai"))?.key ?? "all",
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

export const draftOf = (a: Affiliate): AffiliateDraft => ({
  fullName: a.fullName,
  phone: a.phone === undefined ? "" : a.phone.replace(/^\+84/u, "0"),
  email: a.email ?? "",
  tier: a.tier,
  channels: a.channels ?? "",
});

/** Máy chủ thay cả hồ sơ: gửi đủ năm ô cùng version, ô trống là xóa. */
export const buildUpdate = (d: AffiliateDraft, version: number): UpdateAffiliateRequest => ({
  ...buildCreate(d),
  version,
});

const e164 = (phone: string) => cleanPhone(phone).replace(/^(?:\+84|84|0)/u, "+84");

/**
 * Máy chủ bỏ xác thực danh tính khi đổi họ tên hoặc SĐT (Update của module affiliate). Câu báo trước khi lưu;
 * null: không mất gì.
 */
export function identityWarning(a: Affiliate, d: Pick<AffiliateDraft, "fullName" | "phone">): string | null {
  if (!a.identityVerified || (spaced(d.fullName) === a.fullName && e164(d.phone) === a.phone)) return null;
  const lost = "Lưu xong mất xác thực danh tính, ";
  if (a.status === "closed" || a.status === "rejected") return `${lost}hồ sơ này không xác thực lại được.`;
  return `${lost}phải xác thực lại mới chi được.`;
}

/** Việc phải làm để CTV được xác thực: duyệt thông tin nhận tiền chỉ xác thực khi tên khớp và còn chờ duyệt. */
export const identityNext = (p: Pick<StaffPayoutProfile, "exists" | "verified" | "holderMatches">): string =>
  !p.verified && (!p.exists || p.holderMatches)
    ? "Duyệt thông tin nhận tiền khớp tên là xong."
    : "Vào Thao tác, bấm Xác thực danh tính.";

// Hồ sơ CTV (plan việc 2).

/** Việc làm được trên một hồ sơ; `locked`: hiện nhưng chưa bấm được, kèm lý do. */
export type ActionId =
  "verify" | "approve" | "resume" | "edit" | "suspend" | "reject" | "close" | "code" | "attach" | "adjust" | "erase";
export interface Action {
  id: ActionId;
  locked?: string;
}

/**
 * Đúng trạng thái máy chủ cho phép (module affiliate) và đúng quyền; thiếu quyền thì không có trong danh sách.
 * `full`: số CTV tối đa khi giai đoạn thử đã đủ người, chưa đủ là null.
 */
export function actionsOf(
  { affiliate: a, balances: b }: Pick<AffiliateDetail, "affiliate" | "balances">,
  can: (perm: string) => boolean,
  full: number | null = null,
): Action[] {
  if (a.erasedAt !== undefined) return [];
  const out: Action[] = [];
  const is = (...list: AffiliateStatus[]) => list.includes(a.status);
  const add = (show: boolean, id: ActionId, locked?: string) => {
    if (show) out.push(locked === undefined ? { id } : { id, locked });
  };
  const noRoom = full === null ? undefined : `Đã đủ ${String(full)} CTV đang hoạt động của giai đoạn thử`;
  if (can("affiliate.manage")) {
    add(!a.identityVerified && is("pending", "active", "suspended"), "verify");
    add(is("pending"), "approve", noRoom);
    add(is("suspended"), "resume", noRoom);
    add(true, "edit");
    add(is("active"), "suspend");
    add(is("pending"), "reject");
    add(is("active", "suspended"), "close");
    add(is("active", "suspended"), "code");
  }
  // Phải tìm được đơn mới gắn được.
  add(can("affiliate.attribution.manage") && can("order.read") && is("active"), "attach");
  add(can("affiliate.adjust"), "adjust");
  add(
    can("affiliate.settings.manage") && is("closed", "rejected"),
    "erase",
    b.estimated !== 0 || b.pending !== 0 || b.approved !== 0 ? "Còn số dư, chưa xóa được" : undefined,
  );
  return out;
}

/** Việc kế tiếp của hồ sơ: nút đặc. */
export const primaryOf = (actions: readonly Action[]) =>
  (["approve", "resume"] as const).map((id) => actions.find((a) => a.id === id)).find((a) => a !== undefined);

export const ACTION_TEXT: Readonly<Record<ActionId, string>> = {
  verify: "Xác thực danh tính",
  approve: "Duyệt",
  resume: "Kích hoạt lại",
  edit: "Sửa thông tin",
  suspend: "Tạm dừng",
  reject: "Từ chối",
  close: "Đóng CTV",
  code: "Đổi mã",
  attach: "Gắn vào đơn",
  adjust: "Điều chỉnh số dư",
  erase: "Xóa",
};

export const METHOD_TEXT: Readonly<Record<VerifyIdentityRequest["method"], string>> = {
  in_person: "Gặp trực tiếp",
  video_call: "Gọi video",
  vneid: "Qua VNeID",
  other: "Cách khác",
};
export const METHODS = ["in_person", "video_call", "vneid", "other"] as const;

/**
 * Lỗi của ghi chú xác thực và lý do duyệt khi có dãy từ 9 chữ số; undefined: gửi được. Cùng luật hasLongNumber của
 * internal/modules/affiliate/affiliates.go: bỏ khoảng trắng (kể cả xuống dòng), chấm, mọi loại gạch rồi mới đếm.
 */
export const longNumberError = (note: string) =>
  /[0-9]{9,}/u.test(note.replace(/[.\p{White_Space}\p{Pd}]/gu, ""))
    ? "Có dãy từ 9 chữ số, tính cả khi viết cách, chấm, gạch. Bỏ số đó đi; ngày giờ thì viết 26/12/2026 lúc 9 giờ."
    : undefined;

export const REASON_SHORT = "Ghi lý do, ít nhất 10 ký tự";
/** Lỗi của lý do duyệt khi tên chủ tài khoản khác tên CTV: 10 đến 500 ký tự, đếm như máy chủ (biểu tượng là 1). */
export function approveReasonError(reason: string): string | undefined {
  const n = Array.from(reason.trim()).length;
  if (n > 500) return `Lý do dài ${String(n)} ký tự, tối đa 500`;
  return longNumberError(reason) ?? (n < 10 ? REASON_SHORT : undefined);
}

export interface AdjustDraft {
  sign: "add" | "sub";
  amount: string;
  reason: string;
}

/** Mỗi lần điều chỉnh tối đa 50 triệu (maxAdjustment của module affiliate). */
export const MAX_ADJUST = 50_000_000;

export function validateAdjust(d: AdjustDraft): { amount?: string; reason?: string } {
  const errors: { amount?: string; reason?: string } = {};
  const amount = parseMoney(d.amount);
  if (amount === null || amount === 0) errors.amount = "Nhập số tiền lớn hơn 0";
  else if (amount > MAX_ADJUST) errors.amount = "Mỗi lần tối đa 50.000.000đ";
  const reason = longReasonError(d.reason);
  if (reason !== undefined) errors.reason = reason;
  return errors;
}

/** Số dư được duyệt sau khi điều chỉnh: dòng xem trước duy nhất màn tự tính. */
export const adjustPreview = (balance: number, sign: AdjustDraft["sign"], amount: number) =>
  sign === "add" ? balance + amount : balance - amount;

const LEDGER_TEXT: Readonly<Record<LedgerEntry["kind"], string>> = {
  accrual: "Ghi nhận",
  approve: "Duyệt",
  reversal: "Trừ hoa hồng",
  clawback: "Thu hồi",
  adjustment: "Điều chỉnh",
  payout: "Chi trả",
};

/** Vì sao trừ, thu hồi (reasonCode). */
const TAKEN_TEXT: Readonly<Record<string, string>> = {
  order_cancelled: "Hủy đơn",
  returned_before_delivery: "Hoàn hàng",
  fully_returned: "Hoàn hàng",
  partially_returned: "Hoàn hàng",
  delivery_reversed: "Hãng báo lại chưa giao",
  attribution_rejected: "Không tính",
  attribution_changed: "Đổi sang CTV khác",
  line_removed: "Bỏ món khỏi đơn",
};

/** Tên dòng sổ. Máy chủ không rõ lý do trừ thì dùng chữ trung tính. */
export function ledgerText(e: LedgerEntry): string {
  const why = e.reasonCode === undefined ? undefined : TAKEN_TEXT[e.reasonCode];
  if (why === undefined || (e.kind !== "reversal" && e.kind !== "clawback")) return LEDGER_TEXT[e.kind];
  return e.kind === "reversal" ? why : `${LEDGER_TEXT.clawback} · ${why}`;
}

/** Số tiền của một dòng sổ: phần đổi ở "Được duyệt", không đụng tới thì phần đổi ở "Chờ duyệt". Không cộng trừ lại. */
export const ledgerAmount = (e: LedgerEntry) =>
  e.approved !== 0 ? { value: e.approved, bucket: "Được duyệt" } : { value: e.pending, bucket: "Chờ duyệt" };

/** Link giới thiệu: trang của website shop (tên miền ở mục Website) kèm ?ref=<mã> (spec 03-affiliate mục 3). */
export function refLink(domain: string, code: string, path = "/"): string {
  const url = new URL(path, `https://${domain}`);
  url.searchParams.set("ref", code);
  return url.toString();
}

/** Chữ phải gõ lại để xóa: mã CTV, người chưa có mã thì họ tên. */
export const erasePhrase = (a: { code?: string; fullName: string }) => a.code ?? a.fullName;
export const samePhrase = (typed: string, phrase: string) => {
  const norm = (s: string) => s.normalize("NFC").trim().replace(/\s+/gu, " ").toLocaleUpperCase("vi");
  return norm(typed) === norm(phrase);
};
