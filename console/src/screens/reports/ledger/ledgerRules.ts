// Sổ kế toán (plan docs/plan/ke-toan.md việc 1): sáu sổ của Thông tư 152/2025/TT-BTC, ô lọc và cột của từng sổ,
// luật nhập thuế suất, kỳ theo tháng. Số trong sổ là của máy chủ (việc 3); ở đây không có phép tính tiền nào.

export type LedgerId = "s1a" | "s2a" | "s2b" | "s2c" | "s2d" | "s2e";
export type TaxField = "vat" | "pit";

export interface Ledger {
  id: LedgerId;
  code: string;
  name: string;
  /** Dùng khi nào (theo cách nộp thuế, Thông tư không ghi mức doanh thu). */
  when: string;
  /** Ô thuế suất của sổ; sổ có ô thuế thì có ô Nhóm ngành nghề. */
  taxes: readonly TaxField[];
  /** Có: sổ còn khóa, kèm điều còn thiếu. */
  missing?: string;
}

export const LEDGERS: readonly Ledger[] = [
  {
    id: "s1a",
    code: "S1a",
    name: "Doanh thu bán hàng hóa, dịch vụ",
    when: "Hộ không phải nộp thuế GTGT, TNCN",
    taxes: [],
  },
  {
    id: "s2a",
    code: "S2a",
    name: "Doanh thu, thuế theo % doanh thu",
    when: "Nộp thuế GTGT và TNCN theo % doanh thu",
    taxes: ["vat", "pit"],
  },
  {
    id: "s2b",
    code: "S2b",
    name: "Doanh thu, thuế GTGT theo %",
    when: "Nộp GTGT theo % doanh thu, TNCN theo thu nhập",
    taxes: ["vat"],
  },
  {
    id: "s2c",
    code: "S2c",
    name: "Chi tiết doanh thu, chi phí",
    when: "Đi cùng S2b",
    taxes: [],
    missing: "CRM chưa có chỗ nhập chi phí",
  },
  {
    id: "s2d",
    code: "S2d",
    name: "Chi tiết hàng hóa nhập, xuất, tồn",
    when: "Đi cùng S2b",
    taxes: [],
    missing: "Chưa có giá trị tồn đầu kỳ",
  },
  {
    id: "s2e",
    code: "S2e",
    name: "Chi tiết tiền mặt, tiền gửi",
    when: "Đi cùng S2b",
    taxes: [],
    missing: "CRM chưa có sổ quỹ, phiếu thu chi",
  },
];

const OPEN = LEDGERS.filter((l) => l.missing === undefined);

/** Sổ mở được theo mã trên đường link; mã lạ hay sổ khóa thì là sổ đầu. */
export function ledgerOf(id: string | null): Ledger {
  const first = OPEN[0];
  if (first === undefined) throw new Error("không có sổ nào mở");
  return OPEN.find((l) => l.id === id) ?? first;
}

export const TAX_LABEL: Readonly<Record<TaxField, string>> = { vat: "Thuế GTGT", pit: "Thuế TNCN" };

/** Nhóm ngành nghề của Thông tư, đúng chữ trên Nhanh. */
export const INDUSTRIES: readonly { id: string; name: string }[] = [
  { id: "hang-hoa", name: "Phân phối, cung cấp hàng hóa" },
  {
    id: "san-xuat",
    name: "Sản xuất, vận tải, dịch vụ có gắn với hàng hóa, xây dựng có bao thầu nguyên vật liệu",
  },
  { id: "dich-vu", name: "Dịch vụ, xây dựng không bao thầu nguyên vật liệu" },
  { id: "noi-dung-so", name: "Cung cấp sản phẩm và dịch vụ nội dung thông tin số" },
  { id: "cho-thue", name: "Cho thuê bất động sản" },
];

export type ColumnId = "code" | "date" | "channel" | "note" | "amount" | TaxField;

/** Cột của sổ, đúng thứ tự của Nhanh; S1a gọi cột đầu là "ID chứng từ". */
export function ledgerColumns(l: Ledger): { id: ColumnId; label: string }[] {
  return [
    { id: "code", label: l.id === "s1a" ? "ID chứng từ" : "Số hiệu" },
    { id: "date", label: "Ngày tháng" },
    { id: "channel", label: "Kênh bán" },
    { id: "note", label: "Diễn giải" },
    { id: "amount", label: "Số tiền" },
    ...l.taxes.map((t) => ({ id: t, label: TAX_LABEL[t] })),
  ];
}

const RATE = /^\d{1,2}([.,]\d{1,2})?$/u;

/** Thuế suất người dùng gõ ("1", "1,5"), tính bằng %; null khi trống hay sai. */
export function parseRate(text: string): number | null {
  const t = text.trim();
  if (!RATE.test(t)) return null;
  return Number(t.replace(",", "."));
}

/** Lỗi dưới ô thuế suất; không tự điền số vì thuế suất do kế toán quyết. */
export function rateError(field: TaxField, text: string): string | undefined {
  if (text.trim() === "") return `Nhập thuế suất ${TAX_LABEL[field].slice(5)} kế toán đang dùng, ví dụ 1`;
  return parseRate(text) === null ? "Chỉ nhập số từ 0 đến 99,99, ví dụ 1 hoặc 0,5" : undefined;
}

/** "2026-12" thành "12/2026". */
export const monthText = (key: string) => `${key.slice(5)}/${key.slice(0, 4)}`;

/** `count` tháng tới tháng của `today` (2026-12-30), mới nhất trước. */
export function monthsBack(today: string, count: number): string[] {
  let [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(`${String(y)}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) [y, m] = [y - 1, 12];
  }
  return out;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/u;

/** Kỳ của sổ từ đường link; thiếu hay sai thì là tháng này. Tối đa 12 tháng, không quá tháng này. */
export function ledgerPeriod(from: string | null, to: string | null, today: string): { from: string; to: string } {
  const now = today.slice(0, 7);
  const ok = (v: string | null): v is string => v !== null && MONTH.test(v) && v <= now;
  const end = ok(to) ? to : now;
  const start = ok(from) && from <= end ? from : end;
  const earliest = monthsBack(`${end}-01`, 12).at(-1) ?? end;
  return { from: start < earliest ? earliest : start, to: end };
}
