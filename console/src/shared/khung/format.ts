// Định dạng chữ số trên màn hình mới: tiền đồng, số đếm, ngày giờ múi Việt Nam, SĐT che giữa. Chỉ đổi giá
// trị thành chữ; cách hiện (không xuống dòng, chữ số đều cột) do component Money, Num trong cells.tsx lo.
import { VN_TIME_ZONE } from "../../app/time";

const NUM = new Intl.NumberFormat("vi-VN");

/** Số đếm có dấu chấm nghìn: 99999 → "99.999". */
export function formatCount(n: number): string {
  return NUM.format(n);
}

/** Tiền đồng (int64 đồng): 1234567890 → "1.234.567.890đ"; âm (hoàn tiền) → "−489.000đ" (dấu trừ thật, không gạch nối). */
export function formatMoney(n: number): string {
  const s = `${NUM.format(Math.abs(n))}đ`;
  return n < 0 ? `−${s}` : s;
}

const DAY = new Intl.DateTimeFormat("vi-VN", {
  timeZone: VN_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const TIME = new Intl.DateTimeFormat("vi-VN", {
  timeZone: VN_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function parts(f: Intl.DateTimeFormat, d: Date): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of f.formatToParts(d)) out[p.type] = p.value;
  return out;
}

/** Ngày theo giờ Việt Nam: "18/12/2026". */
export function formatDate(d: Date | string): string {
  const p = parts(DAY, new Date(d));
  return `${p.day ?? ""}/${p.month ?? ""}/${p.year ?? ""}`;
}

/** Ngày giờ ngắn theo giờ Việt Nam: cùng ngày với `now` → "14:02 hôm nay"; cùng năm → "17/12 09:15"; khác năm có năm. */
export function formatDateTime(d: Date | string, now: Date = new Date()): string {
  const at = new Date(d);
  const t = parts(TIME, at);
  const hm = `${t.hour ?? ""}:${t.minute ?? ""}`;
  const a = parts(DAY, at);
  const b = parts(DAY, now);
  if (a.day === b.day && a.month === b.month && a.year === b.year) return `${hm} hôm nay`;
  const dm = `${a.day ?? ""}/${a.month ?? ""}`;
  return a.year === b.year ? `${dm} ${hm}` : `${dm}/${a.year ?? ""} ${hm}`;
}

/** Chỉ các chữ số, dạng trong nước: "+84912345678" → "0912345678". */
function localDigits(phone: string): string {
  const d = phone.replace(/\D/gu, "");
  return d.startsWith("84") && d.length === 11 ? `0${d.slice(2)}` : d;
}

/** SĐT che giữa, chỉ để nhận ra: "0912345678" → "0912 ••• 678". Số ngắn hơn 7 chữ số chỉ giữ 3 số cuối. */
export function maskPhone(phone: string): string {
  // Máy chủ đã che ("******1234") thì giữ nguyên.
  if (phone.includes("*")) return phone;
  const d = localDigits(phone);
  if (d.length < 7) return d.length <= 3 ? d : `••• ${d.slice(-3)}`;
  return `${d.slice(0, 4)} ••• ${d.slice(-3)}`;
}

/** SĐT đầy đủ của khách đã chọn: "+84912345678" → "0912 345 678"; dạng khác giữ nguyên. */
export function displayPhone(phone: string): string {
  const local = localDigits(phone);
  return /^0\d{9}$/.test(local) ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : phone;
}

/** SĐT nhập tay → dạng ShipAddress.phone (^\+?[0-9]{8,15}$): bỏ khoảng trắng, chấm, gạch. */
export function cleanPhone(s: string): string {
  return s.trim().replace(/[\s.-]/g, "");
}

/** Chữ của ô giá cho số nguyên đồng ("350.000"). */
export function moneyInput(v: number | undefined): string {
  return v === undefined ? "" : NUM.format(v);
}

/** Đọc ô giá: "350.000", "350000", "350 000", có thể kèm "đ". Sai dạng, số lẻ, âm, quá lớn → null. */
export function parseMoney(s: string): number | null {
  const t = s.replace(/đ/g, "").trim().replace(/\s+/g, " ");
  let digits: string;
  if (/^\d+$/.test(t)) digits = t;
  else if (/^\d{1,3}([. ]\d{3})+$/.test(t)) digits = t.replace(/[. ]/g, "");
  else return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : null;
}
