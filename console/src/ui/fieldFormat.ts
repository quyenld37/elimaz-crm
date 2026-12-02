// Hàm thuần của ô nhập (Task 567): không React, không đồng hồ ngầm (đồng hồ truyền vào).

/** "1.800.000"; số nguyên không âm. */
export function groupDigits(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/gu, ".");
}

/** Tối đa 15 chữ số: nằm gọn trong số nguyên an toàn của JS (tiền là int64 đồng ở máy chủ). */
export const MONEY_MAX_DIGITS = 15;

const GROUPED = /^(\d+|\d{1,3}(\.\d{3})+)$/u;

/**
 * Đọc chữ trong ô tiền thành số nguyên đồng (dấu chấm là dấu nhóm nghìn kiểu Việt, chữ cái và dấu trừ bị bỏ).
 * Trống → null. Trả undefined = từ chối lần sửa đó (ô giữ giá trị cũ): có dấu phẩy (thập phân kiểu Việt, tiền là
 * số nguyên) hoặc quá 15 chữ số. Chữ DÁN vào kiểm riêng bằng `isPasteableMoney` (ở onPaste).
 */
export function parseMoneyInput(raw: string): { value: number | null } | undefined {
  if (raw.includes(",")) return undefined;
  const digits = raw.replace(/\D/gu, "");
  if (digits === "") return { value: null };
  if (digits.replace(/^0+/u, "").length > MONEY_MAX_DIGITS) return undefined;
  return { value: Number(digits) };
}

/**
 * Chữ dán vào ô tiền có đúng kiểu "1800000" hoặc "1.800.000" không. Kiểu khác ("1800000.50", "1,5") bị chặn để
 * không bị hiểu nhầm thành số lớn gấp trăm lần.
 */
export function isPasteableMoney(text: string): boolean {
  return GROUPED.test(text.trim());
}

/** Bỏ dấu cách, chấm, gạch; "+84"/"84" đầu thành "0". */
/** Tỷ lệ máy chủ trả theo phần vạn (bp, đã làm tròn xuống theo hợp đồng API): 1818 → "18,18%", 1250 → "12,5%",
 * 4000 → "40%". Không làm tròn lại; bỏ số 0 thừa sau dấu phẩy. */
export function formatPercentBp(bp: number): string {
  const n = Math.trunc(bp);
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  const frac = String(abs % 100)
    .padStart(2, "0")
    .replace(/0+$/, "");
  return `${sign}${String(Math.floor(abs / 100))}${frac === "" ? "" : `,${frac}`}%`;
}

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/gu, "");
  if (raw.trim().startsWith("+84") || (digits.startsWith("84") && digits.length >= 11)) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

/** "0912 345 678" (nhóm 4-3-3) để đọc. */
export function formatPhone(normalized: string): string {
  return [normalized.slice(0, 4), normalized.slice(4, 7), normalized.slice(7)].filter((p) => p !== "").join(" ");
}

export function phoneError(normalized: string): string | undefined {
  if (normalized === "") return undefined;
  if (!normalized.startsWith("0")) return "Số điện thoại phải bắt đầu bằng 0 (hoặc +84).";
  if (normalized.length !== 10) return "Số điện thoại gồm 10 số, ví dụ 0912 345 678.";
  return undefined;
}

/** Chữ thường, bỏ dấu, đ → d: để tìm trong danh sách không cần gõ dấu. */
export function foldVN(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gu, "d");
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function vnDay(ms: number): { y: number; m: number; d: number } {
  const t = new Date(ms + VN_OFFSET_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

function ymd(p: { y: number; m: number; d: number }): string {
  return `${String(p.y)}-${pad(p.m)}-${pad(p.d)}`;
}

export type RangePreset = "today" | "7d" | "month";

/** Khoảng theo giờ Việt Nam, dạng "YYYY-MM-DDTHH:mm" (khớp ô datetime-local). `now` do bên gọi đưa vào. */
export function rangePreset(kind: RangePreset, now: Date): { from: string; to: string } {
  const today = vnDay(now.getTime());
  if (kind === "today") return { from: `${ymd(today)}T00:00`, to: `${ymd(today)}T23:59` };
  if (kind === "7d") {
    const start = vnDay(now.getTime() - 6 * 24 * 60 * 60 * 1000);
    return { from: `${ymd(start)}T00:00`, to: `${ymd(today)}T23:59` };
  }
  const last = new Date(Date.UTC(today.y, today.m, 0)).getUTCDate();
  const ym = `${String(today.y)}-${pad(today.m)}`;
  return { from: `${ym}-01T00:00`, to: `${ym}-${pad(last)}T23:59` };
}

/** "2026-11-30T23:59" (giờ VN) → ISO có +07:00. Cuối khoảng lấy hết phút đó (:59.999). Trống → undefined. */
export function vnLocalToIso(local: string, endOfRange = false): string | undefined {
  if (local === "") return undefined;
  return `${local}${endOfRange ? ":59.999" : ":00"}+07:00`;
}
