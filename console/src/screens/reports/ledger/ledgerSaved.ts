// Sổ đã lưu trên máy chủ (plan docs/plan/ke-toan.md việc 3): lưu là máy chủ tự tính lại sổ theo bộ lọc rồi giữ nguyên số
// lúc lưu. Ở đây chỉ đổi qua lại giữa bộ lọc của màn và tham số của API.
import { useQuery } from "@tanstack/react-query";
import {
  getSavedLedger,
  listSavedLedgers,
  saveSalesLedger,
  type SaveLedgerRequest,
  type SavedLedger,
  type SavedLedgerDetail,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { ledgerParams, type LedgerQuery } from "./ledgerData";
import type { Made } from "./ledgerForm";
import { INDUSTRIES, ledgerOf, type TaxField } from "./ledgerRules";

export const SAVED_LEDGERS_KEY = "reports.ledgers.saved";

/** Thân yêu cầu lưu sổ `made` (đúng bộ lọc lúc tạo). Chỉ gọi cho ba sổ doanh thu. */
export function saveBody(made: Pick<Made, "ledger" | "industry">, q: LedgerQuery): SaveLedgerRequest {
  const id = made.ledger.id;
  if (id !== "s1a" && id !== "s2a" && id !== "s2b") throw new Error(`sổ ${id} chưa lưu được`);
  return { ledger: id, ...ledgerParams(q), ...(made.industry === "" ? {} : { industry: made.industry }) };
}

export const saveLedger = (key: string, body: SaveLedgerRequest) =>
  unwrap(saveSalesLedger({ body, headers: { "Idempotency-Key": key } }));

export function useSavedLedgers() {
  return useQuery({ queryKey: queryKey(SAVED_LEDGERS_KEY), queryFn: () => unwrap(listSavedLedgers()) });
}

export function useSavedLedger(id: string | null) {
  return useQuery({
    queryKey: queryKey(SAVED_LEDGERS_KEY, id ?? ""),
    queryFn: () => unwrap(getSavedLedger({ path: { id: id ?? "" } })),
    enabled: id !== null,
  });
}

/** Phần vạn → chữ thuế suất của ô nhập (100 → "1", 50 → "0,5"). */
const rateText = (basisPoints: number) => String(basisPoints / 100).replace(".", ",");

/** Bộ lọc trên đường link để tạo lại đúng sổ đã lưu. Sổ lưu nhiều kênh thì bỏ lọc kênh (màn chỉ lọc một kênh). */
export function savedParams(s: SavedLedger): string {
  const sp = new URLSearchParams({ so: s.ledger, tu: s.period.from.slice(0, 7), den: s.period.to.slice(0, 7) });
  const [channel, ...more] = s.channel;
  if (channel !== undefined && more.length === 0) sp.set("kenh", channel);
  const industry = INDUSTRIES.find((i) => i.name === s.industry);
  if (industry !== undefined) sp.set("nganh", industry.id);
  if (s.vatRate !== undefined) sp.set("gtgt", rateText(s.vatRate));
  if (s.pitRate !== undefined) sp.set("tncn", rateText(s.pitRate));
  return sp.toString();
}

/** Sổ đã lưu → sổ để hiện, in, xuất như sổ vừa tạo. */
export function madeOfSaved(d: SavedLedgerDetail): Made {
  const s = d.saved;
  const rates: Partial<Record<TaxField, number>> = {};
  if (s.vatRate !== undefined) rates.vat = s.vatRate / 100;
  if (s.pitRate !== undefined) rates.pit = s.pitRate / 100;
  return {
    key: `da-luu:${s.id}`,
    ledger: ledgerOf(s.ledger),
    result: { rows: d.report.rows, total: d.report.total },
    from: s.period.from.slice(0, 7),
    to: s.period.to.slice(0, 7),
    industry: s.industry,
    rates,
    params: savedParams(s),
  };
}

const AT = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hourCycle: "h23",
});

/** "09:14 ngày 05/01/2027", giờ Việt Nam. */
export function savedAtText(iso: string): string {
  const p = Object.fromEntries(AT.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.hour ?? ""}:${p.minute ?? ""} ngày ${p.day ?? ""}/${p.month ?? ""}/${p.year ?? ""}`;
}
