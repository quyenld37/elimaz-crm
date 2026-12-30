// Số giả của Sổ kế toán (plan docs/plan/ke-toan.md việc 1), chỉ để chủ shop xem màn. Chỉ có ở `npm run dev:gia`; trang
// thật vẫn hiện mục khóa, để không ai lấy số giả đi kê khai. Nối API (việc 3) thì xóa tệp này.
// Thêm `mau=0`, `mau=3`, `mau=5000` hay `mau=tra` (trả nhiều hơn bán) vào đường link để xem ca khó.
import type { TaxField } from "./ledgerRules";

export const LEDGER_DEMO = import.meta.env.MODE === "gia";

export const DEMO_CHANNELS: readonly { id: string; name: string }[] = [
  { id: "website", name: "Website" },
  { id: "facebook", name: "Facebook" },
  { id: "zalo", name: "Zalo" },
  { id: "admin", name: "Admin" },
];

export interface LedgerRow {
  key: string;
  /** Mã đơn hoặc mã phiếu trả hàng. */
  code: string;
  /** 2026-12-05 */
  date: string;
  channel: string;
  kind: "sale" | "return";
  /** Hàng trả lại là số âm. */
  amount: number;
  vat?: number;
  pit?: number;
  /** Có: bấm số hiệu mở được đơn. */
  orderId?: string;
}

export interface LedgerResult {
  rows: LedgerRow[];
  total: { amount: number } & Partial<Record<TaxField, number>>;
}

export interface DemoQuery {
  /** 2026-11 */
  from: string;
  to: string;
  /** "" = mọi kênh. */
  channel: string;
  /** Thuế suất (%) của các cột thuế sổ này có. */
  rates: Partial<Record<TaxField, number>>;
  today: string;
  /** Giá trị `mau` trên đường link. */
  sample: string | null;
  /** Đơn có thật trong dữ liệu giả, gắn vào các dòng đầu để bấm số hiệu mở được. */
  known: readonly { id: string; code: string; isReturn: boolean }[];
}

/** Số giả lặp lại được: cùng hạt cho cùng dãy. */
function dice(seed: number) {
  let s = seed;
  return (max: number) => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    // Bit thấp của dãy này lặp nhanh, lấy bit cao.
    return Math.floor(s / 65_536) % max;
  };
}

function months(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))];
  for (;;) {
    const key = `${String(y)}-${String(m).padStart(2, "0")}`;
    if (key > to) return out;
    out.push(key);
    m += 1;
    if (m === 13) [y, m] = [y + 1, 1];
  }
}

const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

function perMonth(sample: string | null, monthCount: number): number {
  if (sample === "0") return 0;
  if (sample === "3") return monthCount === 1 ? 3 : 1;
  if (sample === "5000") return Math.ceil(5000 / monthCount);
  return 64;
}

/** Thuế của một dòng, làm tròn đồng. */
const taxOf = (amount: number, rate: number) => Math.round((amount * rate) / 100);

export function demoLedger(q: DemoQuery): LedgerResult {
  const list = months(q.from, q.to);
  const each = perMonth(q.sample, list.length);
  const rows: LedgerRow[] = [];
  for (const month of list) {
    const roll = dice(Number(month.replace("-", "")));
    const lastDay = month === q.today.slice(0, 7) ? Number(q.today.slice(8, 10)) : daysIn(month);
    for (let i = 0; i < each; i++) {
      const day = 1 + Math.floor((i * lastDay) / each);
      const channel = DEMO_CHANNELS[roll(DEMO_CHANNELS.length)]?.name ?? "";
      const isReturn = q.sample === "tra" ? roll(5) < 3 : roll(9) === 0;
      const value = (199 + roll(40) * 30) * 1000 * (q.sample === "tra" && isReturn ? 3 : 1);
      rows.push({
        key: `${month}-${String(i)}`,
        code: `${isReturn ? "TH" : "DH"}${month.slice(2, 4)}${month.slice(5)}${String(1000 + i)}`,
        date: `${month}-${String(day).padStart(2, "0")}`,
        channel,
        kind: isReturn ? "return" : "sale",
        amount: isReturn ? -value : value,
      });
    }
  }
  // Gắn đơn có thật vào dòng cùng loại đầu tiên còn trống.
  for (const o of q.known) {
    const row = rows.find((r) => r.orderId === undefined && (r.kind === "return") === o.isReturn);
    if (row === undefined) continue;
    row.code = o.code;
    row.orderId = o.id;
  }
  const picked = q.channel === "" ? rows : rows.filter((r) => r.channel === q.channel);
  const total: LedgerResult["total"] = { amount: 0 };
  for (const r of picked) {
    total.amount += r.amount;
    for (const field of ["vat", "pit"] as const) {
      const rate = q.rates[field];
      if (rate === undefined) continue;
      r[field] = taxOf(r.amount, rate);
      total[field] = (total[field] ?? 0) + r[field];
    }
  }
  return { rows: picked, total };
}

/** Giả một lượt máy chủ tính sổ. */
export const demoWait = () => new Promise<void>((done) => setTimeout(done, 600));
