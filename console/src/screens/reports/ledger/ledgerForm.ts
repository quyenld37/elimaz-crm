// Sổ theo mẫu của Thông tư 152/2025/TT-BTC (plan docs/plan/ke-toan.md việc 2): một bản dựng chung cho bản in và tệp
// Excel, để hai thứ và bảng trên màn cùng một số. Khác cách bày trên màn: S1a không có số hiệu, thuế là dòng cuối
// của nhóm ngành nghề chứ không phải cột. Diễn giải không có tên, SĐT, địa chỉ khách.
import type { LedgerResult, LedgerRow } from "./ledgerData";
import { monthText, type Ledger, type TaxField } from "./ledgerRules";

/** Một sổ đã tạo: số liệu kèm đúng bộ lọc lúc tạo. */
export interface Made {
  key: string;
  ledger: Ledger;
  result: LedgerResult;
  from: string;
  to: string;
  /** Tên nhóm ngành nghề; "" khi sổ không có ô thuế. */
  industry: string;
  rates: Partial<Record<TaxField, number>>;
  /** Bộ lọc trên đường link lúc tạo, để tạo lại đúng sổ này. */
  params: string;
}

/** Hộ kinh doanh ở Cài đặt chung; ô chưa nhập là chuỗi rỗng. */
export interface Holder {
  name: string;
  address: string;
  taxCode: string;
  place: string;
}

export interface FormLine {
  kind: "row" | "group" | "sum";
  /** Một ô cho mỗi cột; số là tiền (đồng). */
  cells: readonly (string | number)[];
}

export interface LedgerForm {
  holder: Holder;
  formNo: string;
  title: string;
  period: string;
  unit: string;
  columns: readonly string[];
  lines: readonly FormLine[];
  signDate: string;
  signer: string;
}

export function noteOf(r: Pick<LedgerRow, "kind" | "code">): string {
  if (r.kind === "return") return `Khách trả hàng, phiếu ${r.code}`;
  if (r.kind === "reversal") return `Hãng hoàn hàng đã báo giao, đơn ${r.code}`;
  return `Bán hàng, đơn ${r.code}`;
}

const TITLE: Readonly<Record<string, string>> = {
  s1a: "Sổ chi tiết doanh thu bán hàng hóa, dịch vụ",
  s2a: "Sổ doanh thu bán hàng hóa, dịch vụ",
  s2b: "Sổ doanh thu bán hàng hóa, dịch vụ",
};

const TAX_NAME: Readonly<Record<TaxField, string>> = { vat: "Thuế GTGT", pit: "Thuế TNCN" };
const RATE = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const dayOf = (key: string) => key.split("-").reverse().join("/");

export const periodText = (from: string, to: string) =>
  from === to ? `Tháng ${monthText(from)}` : `Từ tháng ${monthText(from)} đến tháng ${monthText(to)}`;

/** Thiếu tên hộ hoặc mã số thuế: vẫn xem, in được, nhưng phải nhắc điền ở Cài đặt. */
export const holderMissing = (h: Holder) => h.name.trim() === "" || h.taxCode.trim() === "";

export function ledgerForm(made: Made, holder: Holder, today: string): LedgerForm {
  const { ledger, result } = made;
  const plain = ledger.id === "s1a";
  const columns = plain ? ["Ngày tháng", "Diễn giải", "Số tiền"] : ["Số hiệu", "Ngày tháng", "Diễn giải", "Số tiền"];
  /** Dòng có chữ ở cột Diễn giải và số ở cột Số tiền. */
  const closing = (label: string, value: number): FormLine => ({
    kind: "sum",
    cells: plain ? ["", label, value] : ["", "", label, value],
  });
  const lines: FormLine[] = [];
  if (!plain) lines.push({ kind: "group", cells: [`1. Ngành nghề: ${made.industry}`, "", "", ""] });
  for (const r of result.rows) {
    const tail = [dayOf(r.date), noteOf(r), r.amount];
    lines.push({ kind: "row", cells: plain ? tail : [r.code, ...tail] });
  }
  lines.push(closing(plain ? "Tổng cộng" : "Tổng cộng (1)", result.total.amount));
  for (const t of ledger.taxes) {
    lines.push(closing(`${TAX_NAME[t]} (${RATE.format(made.rates[t] ?? 0)}%)`, result.total[t] ?? 0));
  }
  const [y = "", m = "", d = ""] = today.split("-");
  return {
    holder,
    formNo: `Mẫu số ${ledger.code}-HKD`,
    title: TITLE[ledger.id] ?? ledger.name,
    period: periodText(made.from, made.to),
    unit: "Đồng Việt Nam",
    columns,
    lines,
    signDate: `Ngày ${d} tháng ${m} năm ${y}`,
    signer: "Người đại diện hộ kinh doanh, cá nhân kinh doanh",
  };
}
