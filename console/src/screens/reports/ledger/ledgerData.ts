// Số của Sổ kế toán lấy từ máy chủ (GET /api/v1/reports/sales/ledger, plan docs/plan/ke-toan.md việc 3). Ở đây chỉ đổi
// tham số màn sang tham số máy chủ và kiểm dạng kết quả của lần chạy nền; không có phép tính tiền nào.
import { getSalesLedger, type OrderChannel, type SalesLedgerReport, type SalesLedgerRow } from "../../../api";
import { unwrap } from "../../../app/errors";
import { ORDER_CHANNEL_TEXT } from "../../../shared/orderReport";
import { useReport } from "../useReport";
import type { TaxField } from "./ledgerRules";

export type LedgerRow = SalesLedgerRow;
/** Dòng và tổng của một sổ đã tạo. */
export type LedgerResult = Pick<SalesLedgerReport, "rows" | "total">;

const CHANNEL_IDS: readonly OrderChannel[] = ["facebook", "zalo", "web", "manual", "store"];
/** Kênh của đơn, đúng năm kênh máy chủ có. */
export const LEDGER_CHANNELS: readonly { id: OrderChannel; name: string }[] = CHANNEL_IDS.map((id) => ({
  id,
  name: ORDER_CHANNEL_TEXT[id] ?? id,
}));
export const channelText = (id: string) => ORDER_CHANNEL_TEXT[id] ?? id;

export interface LedgerQuery {
  /** 2026-11 */
  from: string;
  to: string;
  channel: OrderChannel | undefined;
  /** Thuế suất (%) của các cột thuế sổ này có. */
  rates: Partial<Record<TaxField, number>>;
}

const lastDay = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
/** Thuế suất % → phần vạn của máy chủ (1% là 100). */
const basisPoints = (percent: number) => Math.round(percent * 100);

export function ledgerParams(q: LedgerQuery) {
  return {
    from: `${q.from}-01`,
    to: lastDay(q.to),
    ...(q.channel === undefined ? {} : { channel: [q.channel] }),
    ...(q.rates.vat === undefined ? {} : { vatRate: basisPoints(q.rates.vat) }),
    ...(q.rates.pit === undefined ? {} : { pitRate: basisPoints(q.rates.pit) }),
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);
const isTax = (v: unknown) => v === undefined || isInt(v);
const isChannel = (v: unknown): v is OrderChannel => CHANNEL_IDS.some((c) => c === v);

function isRow(v: unknown): v is SalesLedgerRow {
  return (
    isRecord(v) &&
    [v.id, v.code, v.date, v.orderId].every((x) => typeof x === "string") &&
    (v.kind === "sale" || v.kind === "return" || v.kind === "reversal") &&
    isChannel(v.channel) &&
    isInt(v.amount) &&
    isInt(v.shipping) &&
    isTax(v.vat) &&
    isTax(v.pit)
  );
}

/** Kết quả lần chạy nền của sổ → sổ; sai dạng → null. */
export function parseLedger(v: unknown): SalesLedgerReport | null {
  if (!isRecord(v) || v.status !== "ready" || !isRecord(v.period) || !isRecord(v.total)) return null;
  const { from, to } = v.period;
  const { amount, shipping, vat, pit } = v.total;
  if (typeof from !== "string" || typeof to !== "string") return null;
  if (!Array.isArray(v.rows) || !v.rows.every(isRow)) return null;
  if (!isInt(amount) || !isInt(shipping) || !isTax(vat) || !isTax(pit)) return null;
  return {
    status: "ready",
    period: { from, to },
    rows: v.rows,
    total: { amount, shipping, ...(isInt(vat) ? { vat } : {}), ...(isInt(pit) ? { pit } : {}) },
  };
}

/** Tính sổ theo `q`; null là chưa bấm Tạo sổ. */
export function useLedger(q: LedgerQuery | null) {
  const query = ledgerParams(q ?? { from: "2000-01", to: "2000-01", channel: undefined, rates: {} });
  return useReport<SalesLedgerReport>({
    report: "ledger",
    params: query,
    enabled: q !== null,
    load: () => unwrap(getSalesLedger({ query })),
    parse: parseLedger,
  });
}
