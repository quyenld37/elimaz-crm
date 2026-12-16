// Dữ liệu và chữ dùng chung của bộ màn CTV (chương trình cộng tác viên): khóa truy vấn, tiền, nhãn trạng thái.
import { useQueryClient } from "@tanstack/react-query";
import { listAffiliates, listOrders } from "../../api";
import type { AffiliateStatus, AffiliateTier, CommissionRule, CommissionStatus, Payout, PayoutRun } from "../../api";
import { unwrap } from "../../app/errors";
import type { WriteResult } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import type { Tone } from "../../ui";

export const CTV_TOPIC = "affiliate";
export const PAGE = 50;
export const headers = (key: string) => ({ "Idempotency-Key": key });
export const ctvKey = (...parts: unknown[]) => queryKey(CTV_TOPIC, ...parts);

/** Quyền của người xem: dùng chung với màn Đơn. */
export { usePerms } from "../don/orderData";

/** Đọc lại mọi dữ liệu CTV đang mở. */
export function useReloadCtv() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: queryKey(CTV_TOPIC) });
  };
}

const NUM = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
/** "690.000 ₫"; số âm "−7.200 ₫" (dấu trừ U+2212). */
export const vnd = (n: number): string => `${n < 0 ? "−" : ""}${NUM.format(Math.abs(n))} ₫`;
export const num = (n: number): string => NUM.format(n);

const DAY = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
/** "18/11/2026" theo giờ Việt Nam; chuỗi không phải ngày → "—". */
export function day(iso: string | undefined): string {
  if (iso === undefined) return "—";
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? "—" : DAY.format(ms);
}

/** Ngày YYYY-MM-DD hôm nay theo giờ Việt Nam cộng `plus` ngày. */
export function ymdToday(plus = 0): string {
  const t = new Date(Date.now() + plus * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(t);
}

export const STATUS_LABEL: Record<AffiliateStatus, string> = {
  pending: "Chờ duyệt",
  active: "Đang hoạt động",
  suspended: "Tạm dừng",
  closed: "Đã đóng",
  rejected: "Từ chối",
};
export const STATUS_TONE_OF: Record<AffiliateStatus, Tone> = {
  pending: "attention",
  active: "success",
  suspended: "off",
  closed: "off",
  rejected: "danger",
};
export const TIER_LABEL: Record<AffiliateTier, string> = {
  referrer: "Người giới thiệu",
  ctv: "CTV",
  koc: "KOC",
  strategic: "Đối tác chiến lược",
};
const TIER_KEYS: readonly AffiliateTier[] = ["referrer", "ctv", "koc", "strategic"];
export const TIER_OPTIONS = TIER_KEYS.map((value) => ({ value, label: TIER_LABEL[value] }));

export const COMMISSION_LABEL: Record<CommissionStatus, string> = {
  estimated: "Dự kiến",
  pending: "Chờ duyệt",
  approved: "Được duyệt",
  paid: "Đã trả",
  cancelled: "Đã hủy",
};
export const COMMISSION_TONE: Record<CommissionStatus, Tone> = {
  estimated: "new",
  pending: "attention",
  approved: "current",
  paid: "success",
  cancelled: "off",
};

export const SCOPE_LABEL: Record<CommissionRule["scope"], string> = {
  affiliate: "Riêng CTV",
  product: "Sản phẩm",
  tier: "Nhóm",
  default: "Mặc định",
};
export const RULE_LABEL: Record<CommissionRule["status"], string> = {
  draft: "Nháp",
  approved: "Đã duyệt",
  retired: "Đã ngừng",
};
export const RULE_TONE: Record<CommissionRule["status"], Tone> = { draft: "new", approved: "success", retired: "off" };

export const RUN_LABEL: Record<PayoutRun["status"], string> = {
  draft: "Nháp",
  approved: "Đã duyệt",
  closed: "Đã đóng",
  cancelled: "Đã hủy",
};
export const RUN_TONE: Record<PayoutRun["status"], Tone> = {
  draft: "new",
  approved: "current",
  closed: "success",
  cancelled: "off",
};

export const PAYOUT_LABEL: Record<Payout["status"], string> = {
  draft: "Nháp",
  blocked: "Bị chặn",
  carried: "Dồn sang kỳ sau",
  approved: "Chờ chuyển",
  paid: "Đã trả",
  failed: "Lỗi",
};
export const PAYOUT_TONE: Record<Payout["status"], Tone> = {
  draft: "new",
  blocked: "danger",
  carried: "off",
  approved: "current",
  paid: "success",
  failed: "danger",
};

/** Lý do khoản được dồn sang kỳ sau, bằng lời. */
export function carryText(p: Payout): string {
  if (p.carryReason === "below_threshold") return "Dưới ngưỡng";
  if (p.carryReason === "negative_balance") return "Số âm";
  if (p.carryReason === "zero") return "Bằng 0";
  return p.net < 0 ? "Số âm" : p.net === 0 ? "Bằng 0" : "Dưới ngưỡng";
}

/** Chọn lại giá trị kiểu hẹp từ chuỗi của ô chọn (không ép kiểu). */
export function pick<T extends string>(all: readonly T[], v: string, fallback: T): T {
  return all.find((x) => x === v) ?? fallback;
}

/** Ô % ("7,5") ↔ điểm cơ bản (750): dùng chung với màn Mã giảm giá (ô % nhận cả 0). */
export { percentOrZero as percentToBp, percentInput as bpToPercent } from "../ma-giam-gia/couponRules";

/** Lỗi do màn tự kiểm (không phải của máy chủ): câu tiếng Việt hiện nguyên trong hộp. */
export class Refusal extends Error {}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Mã CTV (viết hoa hay thường) → id; không thấy thì ném Refusal. */
export async function affiliateIdByCode(code: string): Promise<string> {
  const want = code.trim().toUpperCase();
  const page = await unwrap(listAffiliates({ query: { q: want, limit: 20 } }));
  const hit = page.items.find((a) => a.code?.toUpperCase() === want);
  if (hit === undefined) throw new Refusal(`Không có CTV mã ${want}`);
  return hit.id;
}

/** Chạy hàm có thể ném Refusal thành kết quả ghi (ok: false) để hộp hiện câu lỗi. */
export async function guard<T>(f: () => Promise<WriteResult<T>>): Promise<WriteResult<T>> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, error: e };
    throw e;
  }
}

/** Mã đơn (DH…) → id đơn; không thấy thì ném Refusal. */
export async function orderIdByCode(code: string): Promise<string> {
  const want = code.trim().toUpperCase();
  const page = await unwrap(listOrders({ query: { q: want, limit: 20 } }));
  const hit = page.items.find((o) => o.code.toUpperCase() === want);
  if (hit === undefined) throw new Refusal(`Không có đơn mã ${want}`);
  return hit.id;
}
