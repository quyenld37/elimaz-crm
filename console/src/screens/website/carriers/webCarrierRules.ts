// Luật thuần của mục Hãng giao: một nơi lưu là cờ showOnWeb, webSort trên tài khoản hãng; hãng ưu tiên và phí dự phòng là
// cài đặt riêng của website. Máy chủ vẫn kiểm: ẩn hãng cuối → last_web_carrier, ưu tiên hãng không hiện →
// carrier_not_on_web, phí ngoài 0–500.000 → setting_out_of_range.
import type { CarrierAccount, SaveWebCarrierSettingsRequest, WebCarrierSettings } from "../../../api";
import { moneyInput, parseMoney } from "../../../shared/khung";

/** Trần của phí dự phòng. */
export const MAX_FALLBACK_FEE = 500_000;
/** Trần web_sort của máy chủ (fulfillment maxWebSort). */
export const MAX_WEB_SORT = 1000;

const byId = (a: CarrierAccount, b: CarrierAccount) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Tài khoản trong thẻ: đang hiện (theo webSort rồi id, đúng thứ tự khách thấy) và chưa hiện; bỏ tài khoản đã thu hồi. */
export function webRows(accounts: readonly CarrierAccount[]): { shown: CarrierAccount[]; hidden: CarrierAccount[] } {
  const live = accounts.filter((a) => a.status !== "revoked");
  const shown = live.filter((a) => a.showOnWeb).sort((a, b) => a.webSort - b.webSort || byId(a, b));
  return { shown, hidden: live.filter((a) => !a.showOnWeb) };
}

/** Lý do không bật hiện trên website được (chỉ tài khoản đang hoạt động mới báo phí, gửi đơn); null = bật được. */
export function blockReason(a: Pick<CarrierAccount, "status">): string | null {
  switch (a.status) {
    case "active":
      return null;
    case "paused":
    case "disabled":
      return "Tạm ngừng: bật lại tài khoản ở Cài đặt, Vận chuyển rồi mới hiện được trên website.";
    case "auth_failed":
      return "Cần cấp quyền lại: hãng từ chối khóa, chưa hiện được trên website.";
    case "draft":
    case "checking":
    case "revoked":
      return "Chưa hoạt động: kiểm tra tài khoản ở Cài đặt, Vận chuyển rồi mới hiện được trên website.";
  }
}

/** Tài khoản a là hãng đang hoạt động cuối cùng còn hiện: ẩn nó thì khách không đặt được. */
export function isLastActive(shown: readonly CarrierAccount[], a: CarrierAccount): boolean {
  return a.status === "active" && !shown.some((x) => x.id !== a.id && x.status === "active");
}

/** Thứ tự cho tài khoản vừa bật: đứng cuối danh sách đang hiện. */
export function nextWebSort(shown: readonly CarrierAccount[]): number {
  return Math.min(MAX_WEB_SORT, Math.max(0, ...shown.map((a) => a.webSort)) + 1);
}

/**
 * Thứ tự mới của cả danh sách đang hiện sau khi đổi chỗ dòng index với dòng kề (dir −1 lên, +1 xuống): mã tài khoản
 * theo thứ tự khách sẽ thấy, gửi một lần bằng reorderWebCarriers. Ra ngoài
 * danh sách → [].
 */
export function moveOrder(shown: readonly CarrierAccount[], index: number, dir: -1 | 1): string[] {
  const j = index + dir;
  if (index < 0 || index >= shown.length || j < 0 || j >= shown.length) return [];
  const next = shown.map((a) => a.id);
  const [moved] = next.splice(index, 1);
  if (moved === undefined) return [];
  next.splice(j, 0, moved);
  return next;
}

/** Số vận đơn 30 ngày theo mã tài khoản, cả hãng đang hiện và chưa hiện. */
export function shipmentCounts(s: WebCarrierSettings | undefined): Map<string, number> {
  return new Map([...(s?.carriers ?? []), ...(s?.hiddenCarriers ?? [])].map((c) => [c.accountId, c.shipments30d]));
}

// ---------------------------------------------------------------- Hãng chọn sẵn, phí dự phòng

export interface WebForm {
  /** Mã tài khoản ưu tiên; "" = không ưu tiên (website để hãng rẻ nhất đứng đầu). */
  preferred: string;
  /** Ô phí dự phòng như người dùng gõ ("30.000"); "" = không có phí dự phòng, "0" = miễn phí. */
  fee: string;
}

export const formOf = (s: WebCarrierSettings): WebForm => ({
  preferred: s.preferredAccountId ?? "",
  fee: moneyInput(s.fallbackFee),
});

export const sameForm = (a: WebForm, b: WebForm) =>
  a.preferred === b.preferred &&
  (a.fee.trim() === "") === (b.fee.trim() === "") &&
  parseMoney(a.fee) === parseMoney(b.fee);

export interface WebFormErrors {
  preferred?: string;
  fee?: string;
}

/** Kiểm form; choices = mã các tài khoản đang hoạt động và đang hiện trên website (ưu tiên được). */
export function validateForm(f: WebForm, choices: readonly string[]): WebFormErrors {
  const e: WebFormErrors = {};
  if (f.preferred !== "" && !choices.includes(f.preferred))
    e.preferred = "Hãng ưu tiên phải đang hiện trên website. Chọn hãng khác hoặc để hãng rẻ nhất.";
  if (f.fee.trim() !== "") {
    const v = parseMoney(f.fee);
    if (v === null) e.fee = "Nhập số tiền, ví dụ 30.000";
    else if (v > MAX_FALLBACK_FEE) e.fee = "Phí dự phòng từ 0 đến 500.000đ";
  }
  return e;
}

export function toRequest(f: WebForm, version: number): SaveWebCarrierSettingsRequest {
  const fee = f.fee.trim() === "" ? null : parseMoney(f.fee);
  return {
    version,
    ...(f.preferred === "" ? {} : { preferredAccountId: f.preferred }),
    ...(fee === null ? {} : { fallbackFee: fee }),
  };
}
