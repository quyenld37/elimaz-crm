// Định dạng chữ số trên màn hình mới (Task 716): tiền đồng, số đếm, ngày giờ múi Việt Nam, SĐT che giữa. Chỉ đổi giá
// trị thành chữ; cách hiện (không xuống dòng, chữ số đều cột) do component Money, Num trong cells.tsx lo.
import { VN_TIME_ZONE } from "../../app/time";

const NUM = new Intl.NumberFormat("vi-VN");

/** Số đếm có dấu chấm nghìn: 99999 → "99.999". */
export function formatCount(n: number): string {
  return NUM.format(n);
}

/** Tiền đồng (int64 đồng): 1234567890 → "1.234.567.890 ₫"; âm (hoàn tiền) → "−489.000 ₫" (dấu trừ thật, không gạch nối). */
export function formatMoney(n: number): string {
  const s = `${NUM.format(Math.abs(n))} ₫`;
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

/** SĐT che giữa, chỉ để nhận ra: "0912345678" → "0912 ••• 678". Số ngắn hơn 7 chữ số chỉ giữ 3 số cuối. */
export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/gu, "");
  if (d.length < 7) return d.length <= 3 ? d : `••• ${d.slice(-3)}`;
  return `${d.slice(0, 4)} ••• ${d.slice(-3)}`;
}

/** Chữ thường, bỏ dấu, đ → d: để tìm trong danh sách không cần gõ dấu ("Đầm" ~ "dam"). */
export function foldVN(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gu, "d");
}
