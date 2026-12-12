// Luật thuần của màn Khách (kế hoạch M2 Task M2-29): chỉ số và đơn vị của quy tắc nhãn (máy chủ lưu tỷ lệ hoàn theo
// phần vạn, màn nhập %), màu nhãn → lớp chip có sẵn, câu cho mã lỗi nhập khách, đánh dấu đuôi SĐT khớp, các lần gộp
// đọc từ dòng thời gian và hạn hoàn tác 30 ngày (Q14).
import type { CustomerTagLink, TagCondition, TimelineItem } from "../../api";
import type { Tone } from "../../ui";

export type TagField = TagCondition["field"];
export type TagOp = TagCondition["op"];

type Unit = "count" | "money" | "percent" | "days";

/** Chỉ số khách dùng được trong quy tắc nhãn, theo thứ tự trong ô chọn (mockup trạng thái E). */
export const TAG_FIELDS: readonly { field: TagField; label: string; unit: Unit }[] = [
  { field: "return_rate_bp", label: "Tỷ lệ hoàn (%)", unit: "percent" },
  { field: "order_count", label: "Số đơn", unit: "count" },
  { field: "delivered_count", label: "Số đơn thành công", unit: "count" },
  { field: "returned_count", label: "Số đơn hoàn", unit: "count" },
  { field: "total_spent", label: "Đã chi (đồng)", unit: "money" },
  { field: "days_since_last_order", label: "Số ngày từ lần mua cuối", unit: "days" },
];

export const OP_TEXT: Readonly<Record<TagOp, string>> = { gte: "từ", lte: "tới" };

const unitOf = (f: TagField): Unit => TAG_FIELDS.find((x) => x.field === f)?.unit ?? "count";

/** Giá trị lớn nhất máy chủ nhận (2^53 − 1, TagConditionInput.value). */
const MAX_VALUE = Number.MAX_SAFE_INTEGER;
const BP_PER_PERCENT = 100;
const MAX_PERCENT_BP = 10_000;

/** Câu nhắc khi giá trị không đổi được (theo đơn vị của chỉ số). */
export function valueHint(f: TagField): string {
  return unitOf(f) === "percent" ? "nhập % từ 0 tới 100, tối đa hai số lẻ" : "nhập số nguyên từ 0";
}

/**
 * Chữ người dùng gõ → giá trị gửi máy chủ; null khi sai. Tỷ lệ hoàn: % (dấu phẩy hay chấm thập phân, tối đa hai số lẻ)
 * → phần vạn. Chỉ số khác: số nguyên không âm, cho phép dấu chấm ngăn hàng nghìn ("5.000.000").
 */
export function toServerValue(f: TagField, text: string): number | null {
  const t = text.trim();
  if (unitOf(f) === "percent") {
    const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(t);
    if (m === null) return null;
    const bp = Number(m[1]) * BP_PER_PERCENT + Number((m[2] ?? "").padEnd(2, "0"));
    return bp <= MAX_PERCENT_BP ? bp : null;
  }
  if (!/^\d{1,3}(\.\d{3})*$|^\d+$/.test(t)) return null;
  const n = Number(t.replace(/\./g, ""));
  return Number.isSafeInteger(n) && n <= MAX_VALUE ? n : null;
}

/** Giá trị máy chủ → chữ hiện trong ô (ngược của toServerValue). */
export function toDisplayValue(f: TagField, value: number): string {
  if (unitOf(f) === "percent") return (value / BP_PER_PERCENT).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
  if (unitOf(f) === "money") return value.toLocaleString("vi-VN");
  return String(value);
}

/** Tỷ lệ hoàn phần vạn → "18,18%". */
export function percentText(bp: number): string {
  return `${toDisplayValue("return_rate_bp", bp)}%`;
}

/** Cột "Nhận / hoàn" của danh sách khách (mockup HV19): "Nhận 9 · hoàn 2 (18,18%)"; chưa có đơn nào xong thì "Chưa có đơn". */
export function receiveReturnText(s: { deliveredCount: number; returnedCount: number; returnRateBp: number }): string {
  if (s.deliveredCount + s.returnedCount === 0) return "Chưa có đơn";
  return `Nhận ${String(s.deliveredCount)} · hoàn ${String(s.returnedCount)} (${percentText(s.returnRateBp)})`;
}

/** 10 khóa màu nhãn (customer.TagColors của máy chủ) và tên hiện trong ô chọn. */
export const TAG_COLORS: readonly { key: string; name: string }[] = [
  { key: "gray", name: "Xám" },
  { key: "red", name: "Đỏ" },
  { key: "orange", name: "Cam" },
  { key: "yellow", name: "Vàng" },
  { key: "green", name: "Xanh lá" },
  { key: "teal", name: "Xanh ngọc" },
  { key: "blue", name: "Xanh dương" },
  { key: "purple", name: "Tím" },
  { key: "pink", name: "Hồng" },
  { key: "brown", name: "Nâu" },
];

// Màu nhãn khách → tông chip (DESIGN.md ux-0312, Luật Một Màu Một Nghĩa): nhãn tính cách khách không bao giờ đỏ. Đỏ,
// cam, hồng → vàng "cần chú ý"; xanh lá, ngọc → xanh "xong tốt"; còn lại → be "bình thường". Mọi nhãn cùng một dáng chip.
const TONE_OF: Readonly<Record<string, Tone>> = {
  red: "attention",
  orange: "attention",
  pink: "attention",
  green: "success",
  teal: "success",
};

export function tagTone(color: string): Tone {
  return Object.hasOwn(TONE_OF, color) ? (TONE_OF[color] ?? "current") : "current";
}

export const TAG_SOURCE_TEXT: Readonly<Record<CustomerTagLink["source"], string>> = {
  staff: "gắn tay",
  rule: "theo quy tắc",
};

/** Câu cho mã lỗi một dòng (ImportError.code, internal/modules/customer/importer_rows.go) và lỗi cả tệp (dòng 0). */
export const IMPORT_ERROR_TEXT: Readonly<Record<string, string>> = {
  required: "Thiếu ô bắt buộc",
  invalid_name: "Họ tên không hợp lệ",
  invalid_phone: "SĐT không hợp lệ",
  invalid_date: "Ngày sinh không đúng dạng dd/mm/yyyy",
  unknown_province: "Không có tỉnh/thành này",
  unknown_ward: "Không có xã/phường này",
  ward_not_in_province: "Xã/phường không thuộc tỉnh đã chọn",
  invalid_text: "Ô có ký tự không dùng được hoặc quá dài",
  tag_too_long: "Tên nhãn quá 50 ký tự",
  too_many_tags: "Quá nhiều nhãn trong một ô",
  import_too_large: "Tệp quá 20.000 dòng hoặc quá 5 MB",
  import_file_invalid: "Tệp không đọc được. Lưu lại bằng Excel dạng .xlsx từ tệp mẫu",
  import_failed: "Lần nhập dừng giữa chừng. Nhập lại cùng tệp, dòng đã thêm không bị trùng",
};

export function importErrorText(code: string): string {
  return Object.hasOwn(IMPORT_ERROR_TEXT, code) ? (IMPORT_ERROR_TEXT[code] ?? code) : `Dòng không hợp lệ (${code})`;
}

/** Tách chuỗi SĐT đã định dạng thành [phần đầu, phần chứa n chữ số cuối] để đánh dấu đuôi số khớp. */
export function markTail(display: string, n: number): [string, string] {
  if (n <= 0) return [display, ""];
  let seen = 0;
  for (let i = display.length - 1; i >= 0; i--) {
    if (/\d/.test(display.charAt(i))) {
      seen += 1;
      if (seen === n) return [display.slice(0, i), display.slice(i)];
    }
  }
  return ["", display];
}

/** Một lần gộp đọc từ dòng thời gian (mục kind merge, lúc hoàn tác từ mục merge_undone cùng refId). */
export interface MergeEntry {
  id: string;
  at: string;
  survivorId: string;
  mergedId: string;
  actor: string;
  undoneAt: string | undefined;
}

/** Các lần gộp có trong các mục dòng thời gian đã tải, mới nhất trước. */
export function mergeEntries(items: readonly TimelineItem[]): MergeEntry[] {
  const undone = new Map(items.filter((i) => i.kind === "merge_undone").map((i) => [i.refId, i.at]));
  return items
    .filter((i) => i.kind === "merge")
    .map((i) => ({
      id: i.refId,
      at: i.at,
      survivorId: i.summary?.survivor_id ?? "",
      mergedId: i.summary?.merged_id ?? "",
      actor: i.actor?.name ?? "",
      undoneAt: undone.get(i.refId),
    }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

const UNDO_WINDOW_MS = 30 * 86_400_000;

/** Hạn cuối hoàn tác một lần gộp: 30 ngày sau lúc gộp (Q14). */
export function undoDeadline(at: string): Date {
  return new Date(Date.parse(at) + UNDO_WINDOW_MS);
}

/** Trạng thái hoàn tác hiện trên dòng; máy chủ vẫn là nơi quyết (merge_not_latest, merge_window_expired). */
export function undoState(e: MergeEntry, now: number): "undone" | "expired" | "open" {
  if (e.undoneAt !== undefined) return "undone";
  return now > undoDeadline(e.at).getTime() ? "expired" : "open";
}

/** Nhóm khách dựng sẵn (Task 573, HV19; bốn nhóm của Nhanh + Tiềm năng) theo thứ tự thẻ trên màn Khách. */
export const SEGMENT_TABS = [
  { key: "common", label: "Phổ thông" },
  { key: "frequent", label: "Mua thường xuyên" },
  { key: "big_spender", label: "Mua nhiều" },
  { key: "lapsed", label: "Lâu không mua" },
  { key: "prospect", label: "Tiềm năng" },
] as const;

export type SegmentKey = (typeof SEGMENT_TABS)[number]["key"];

/** Thẻ đang xem: tất cả, một nhóm dựng sẵn, nhãn "Hay hoàn" (theo quy tắc), hay "Đã xóa". */
export type CustomerView = "all" | SegmentKey | "returns" | "deleted";

/** Tên nhãn quy tắc "Hay hoàn" (nhãn khách có sẵn của shop; thẻ hiện khi shop có nhãn này). */
export const RETURNS_TAG = "Hay hoàn";

const SEGMENT_KEYS: readonly string[] = SEGMENT_TABS.map((s) => s.key);

export function isSegmentKey(v: string): v is SegmentKey {
  return SEGMENT_KEYS.includes(v);
}

interface Thresholds {
  frequentMinDelivered: number;
  bigSpendMin: number;
  lapsedDays: number;
}

const vnNumber = (n: number) => n.toLocaleString("vi-VN");

/** Câu giải thích nhóm đang xem, theo ngưỡng của shop (đổi trong "Ngưỡng nhóm"); "" khi không cần. */
export function segmentHint(view: CustomerView, th: Thresholds | undefined): string {
  switch (view) {
    case "prospect":
      return "Khách chưa có đơn nào (không tính đơn nháp, đơn đã hủy).";
    case "returns":
      return "Khách mang nhãn Hay hoàn, gắn tự động theo quy tắc nhãn.";
    case "deleted":
      return "Khách đã xóa giữ 30 ngày, khôi phục được trong thời gian đó.";
    case "all":
      return "";
  }
  if (th === undefined) return "";
  switch (view) {
    case "lapsed":
      return `Đã mua, đơn gần nhất cách đây hơn ${vnNumber(th.lapsedDays)} ngày.`;
    case "big_spender":
      return `Đã chi từ ${vnNumber(th.bigSpendMin)} ₫ (chưa thuộc nhóm lâu không mua).`;
    case "frequent":
      return `Giao thành công từ ${vnNumber(th.frequentMinDelivered)} đơn (chưa thuộc nhóm mua nhiều, lâu không mua).`;
    case "common":
      return "Đã mua, chưa thuộc nhóm nào khác.";
  }
}

/** Hạn khôi phục còn lại: số ngày làm tròn lên, tối thiểu 0. */
export function daysLeft(untilIso: string, now: Date): number {
  return Math.max(0, Math.ceil((new Date(untilIso).getTime() - now.getTime()) / 86_400_000));
}

/** Từ 20% hoàn trở lên tô đỏ và gắn chip "Hay hoàn" (mockup HV19). */
export const RETURN_WARN_BP = 2000;

/**
 * Một nguồn cho chip và thẻ "Hay hoàn" (Task 603): cùng tên (`RETURNS_TAG`) và cùng ngưỡng. Chip suy từ tỷ lệ hoàn vì
 * API danh sách không trả nhãn; thẻ lọc theo nhãn quy tắc cùng tên, nên quy tắc nhãn nên đặt "tỷ lệ hoàn ≥ 20%".
 */
export const isReturnsRisk = (returnRateBp: number): boolean => returnRateBp >= RETURN_WARN_BP;

export interface SegmentChip {
  label: string;
  tone: Tone;
}

/**
 * Chip ở cột Nhãn của danh sách (mockup man-chinh mục 7). API danh sách không trả nhãn của khách, nên chip suy từ số
 * liệu có sẵn cùng luật với máy chủ (ưu tiên: lâu không mua > mua nhiều > mua thường xuyên > phổ thông; chưa có đơn là
 * tiềm năng) và "Hay hoàn" khi tỷ lệ hoàn từ 20%. Chưa có ngưỡng thì chỉ chip không cần ngưỡng.
 */
export function segmentChips(
  s: { orderCount: number; deliveredCount: number; totalSpent: number; lastOrderAt?: string; returnRateBp: number },
  th: Thresholds | undefined,
  now: Date,
): SegmentChip[] {
  const out: SegmentChip[] = [];
  if (s.orderCount === 0) out.push({ label: "Tiềm năng", tone: "off" });
  else if (th !== undefined) {
    const idle = s.lastOrderAt === undefined ? 0 : (now.getTime() - Date.parse(s.lastOrderAt)) / 86_400_000;
    if (idle > th.lapsedDays) out.push({ label: "Lâu không mua", tone: "off" });
    else if (s.totalSpent >= th.bigSpendMin) out.push({ label: "Mua nhiều", tone: "current" });
    else if (s.deliveredCount >= th.frequentMinDelivered) out.push({ label: "Mua thường xuyên", tone: "current" });
    else out.push({ label: "Phổ thông", tone: "off" });
  }
  if (isReturnsRisk(s.returnRateBp)) out.push({ label: RETURNS_TAG, tone: "attention" });
  return out;
}
