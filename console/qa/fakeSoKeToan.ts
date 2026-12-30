// Sổ doanh thu giả cho `npm run dev:gia` (GET /api/v1/reports/sales/ledger): số lặp lại được, cùng dạng với máy chủ.
// Mỗi tháng 64 chứng từ; kỳ bắt đầu từ tháng 01/2025 thì không có chứng từ nào (xem màn rỗng); tháng 02/2025 thì hàng
// trả nhiều hơn hàng bán (tổng âm).
import type { OrderChannel, SalesLedgerReport, SalesLedgerRow, SavedLedgerDetail } from "../src/api/index.ts";
import type { FakeResult } from "./fakeApi.ts";

const CHANNELS: readonly OrderChannel[] = ["web", "facebook", "manual"];
const EMPTY_MONTH = "2025-01";
const RETURNS_MONTH = "2025-02";
const PER_MONTH = 64;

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
  while (out.length < 24) {
    const key = `${String(y)}-${String(m).padStart(2, "0")}`;
    if (key > to || Number.isNaN(y) || Number.isNaN(m)) break;
    out.push(key);
    m += 1;
    if (m === 13) [y, m] = [y + 1, 1];
  }
  return out;
}

const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** Thuế của một dòng ở thuế suất phần vạn, làm tròn đồng, nửa đồng tròn ra xa 0 như máy chủ. */
const taxOf = (amount: number, rate: number) => Math.sign(amount) * Math.round((Math.abs(amount) * rate) / 10_000);

const rateOf = (text: string | undefined) => (text === undefined || text === "" ? undefined : Number(text));

export interface LedgerFakeQuery {
  /** 2026-11-01 */
  from: string;
  to: string;
  /** Rỗng: mọi kênh. */
  channels: readonly string[];
  vatRate?: string | undefined;
  pitRate?: string | undefined;
  /** Đơn có thật trong dữ liệu giả, gắn vào các dòng bán đầu để bấm số hiệu mở được. */
  known?: readonly { id: string; code: string }[];
}

export function soKeToanGia(q: LedgerFakeQuery): SalesLedgerReport {
  const [vat, pit] = [rateOf(q.vatRate), rateOf(q.pitRate)];
  const rows: SalesLedgerRow[] = [];
  const known = [...(q.known ?? [])];
  for (const month of months(q.from.slice(0, 7), q.to.slice(0, 7))) {
    if (month === EMPTY_MONTH) continue;
    const roll = dice(Number(month.replace("-", "")));
    const lastDay = daysIn(month);
    for (let i = 0; i < PER_MONTH; i++) {
      const day = 1 + Math.floor((i * lastDay) / PER_MONTH);
      const channel = CHANNELS[roll(CHANNELS.length)] ?? "web";
      const pick = roll(18);
      const kind =
        month === RETURNS_MONTH
          ? pick < 11
            ? "return"
            : "sale"
          : pick === 0
            ? "reversal"
            : pick < 3
              ? "return"
              : "sale";
      const value = (199 + roll(40) * 30) * 1000 * (month === RETURNS_MONTH && kind === "return" ? 3 : 1);
      const shipping = kind === "return" ? 0 : roll(3) === 0 ? 30_000 : 0;
      const real = kind === "sale" ? known.shift() : undefined;
      const id = `0195f3b2-50c0-7000-8000-${month.replace("-", "")}${String(i).padStart(6, "0")}`;
      const amount = kind === "sale" ? value : -value;
      rows.push({
        id,
        kind,
        code:
          real?.code ?? `${kind === "return" ? "TH" : "DH"}${month.slice(2, 4)}${month.slice(5)}${String(1000 + i)}`,
        date: `${month}-${String(day).padStart(2, "0")}`,
        channel,
        orderId: real?.id ?? id,
        amount,
        shipping: kind === "reversal" && shipping > 0 ? -shipping : shipping,
        ...(vat === undefined ? {} : { vat: taxOf(amount, vat) }),
        ...(pit === undefined ? {} : { pit: taxOf(amount, pit) }),
      });
    }
  }
  const picked = q.channels.length === 0 ? rows : rows.filter((r) => q.channels.includes(r.channel));
  const sum = (f: "amount" | "shipping" | "vat" | "pit") => picked.reduce((n, r) => n + (r[f] ?? 0), 0);
  return {
    status: "ready",
    period: { from: q.from, to: q.to },
    rows: picked,
    total: {
      amount: sum("amount"),
      shipping: sum("shipping"),
      ...(vat === undefined ? {} : { vat: sum("vat") }),
      ...(pit === undefined ? {} : { pit: sum("pit") }),
    },
  };
}

/** Sổ đã lưu của dev:gia: giữ trong bộ nhớ của dev server. */
const savedLedgers: SavedLedgerDetail[] = [];
const text = (v: unknown) => (typeof v === "string" ? v : "");
const rate = (v: unknown) => (typeof v === "number" ? v : undefined);

/** Ba đường sổ đã lưu (lưu, liệt kê, mở); undefined: không phải đường của sổ đã lưu. */
export function soDaLuuGia(method: string, path: string, body: Record<string, unknown>): FakeResult | undefined {
  if (path === "sales/ledgers" && method === "GET") {
    return { status: 200, body: { items: savedLedgers.map((d) => d.saved) } };
  }
  if (path === "sales/ledgers" && method === "POST") {
    const ledger = body.ledger === "s2a" || body.ledger === "s2b" ? body.ledger : "s1a";
    const [vatRate, pitRate] = [rate(body.vatRate), rate(body.pitRate)];
    const asked: readonly unknown[] = Array.isArray(body.channel) ? body.channel : [];
    const channel = CHANNELS.filter((c) => asked.includes(c));
    const report = soKeToanGia({
      from: text(body.from),
      to: text(body.to),
      channels: channel,
      vatRate: vatRate?.toString(),
      pitRate: pitRate?.toString(),
    });
    const saved = {
      id: `0195f3b2-50d0-7000-8000-${String(savedLedgers.length + 1).padStart(12, "0")}`,
      ledger,
      period: report.period,
      channel,
      ...(vatRate === undefined ? {} : { vatRate }),
      ...(pitRate === undefined ? {} : { pitRate }),
      industry: text(body.industry),
      rowCount: report.rows.length,
      total: report.total,
      fullScope: true,
      savedBy: "0195f3b2-0001-7000-8000-000000000001",
      savedByName: "Chủ shop",
      savedAt: new Date().toISOString(),
    } satisfies SavedLedgerDetail["saved"];
    savedLedgers.unshift({ saved, report });
    return { status: 201, body: saved };
  }
  const id = /^sales\/ledgers\/([^/]+)$/u.exec(path)?.[1];
  if (id === undefined || method !== "GET") return undefined;
  const found = savedLedgers.find((d) => d.saved.id === id);
  return found === undefined
    ? { status: 404, body: { error: "not_found", request_id: "qa-so-404" } }
    : { status: 200, body: found };
}
