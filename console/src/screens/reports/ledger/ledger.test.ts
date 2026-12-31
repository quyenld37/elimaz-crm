import { describe, expect, it } from "vitest";
import { soKeToanGia, type LedgerFakeQuery } from "../../../../qa/fakeSoKeToan";
import { ledgerParams, parseLedger } from "./ledgerData";
import { LEDGERS, ledgerColumns, ledgerOf, ledgerPeriod, monthsBack, parseRate, rateError } from "./ledgerRules";

const q = (more: Partial<LedgerFakeQuery> = {}): LedgerFakeQuery => ({
  from: "2026-12-01",
  to: "2026-12-31",
  channels: [],
  ...more,
});

describe("luật sổ kế toán", () => {
  it("chỉ ba sổ doanh thu mở được; mã lạ hay sổ khóa về S1a", () => {
    expect(LEDGERS.filter((l) => l.missing === undefined).map((l) => l.code)).toEqual(["S1a", "S2a", "S2b"]);
    expect(ledgerOf("s2b").code).toBe("S2b");
    expect(ledgerOf("s2d").code).toBe("S1a");
    expect(ledgerOf(null).code).toBe("S1a");
  });

  it("cột theo từng sổ, đúng thứ tự của Nhanh", () => {
    const labels = (id: string) => ledgerColumns(ledgerOf(id)).map((c) => c.label);
    expect(labels("s1a")).toEqual(["ID chứng từ", "Ngày tháng", "Kênh bán", "Diễn giải", "Số tiền"]);
    expect(labels("s2a")).toEqual([
      "Số hiệu",
      "Ngày tháng",
      "Kênh bán",
      "Diễn giải",
      "Số tiền",
      "Thuế GTGT",
      "Thuế TNCN",
    ]);
    expect(labels("s2b")).toEqual(["Số hiệu", "Ngày tháng", "Kênh bán", "Diễn giải", "Số tiền", "Thuế GTGT"]);
  });

  it("thuế suất: nhận 1 và 0,5; trống hay sai thì báo, không tự điền", () => {
    expect(parseRate("1")).toBe(1);
    expect(parseRate(" 0,5 ")).toBe(0.5);
    expect(parseRate("1.25")).toBe(1.25);
    expect(parseRate("")).toBeNull();
    expect(parseRate("100")).toBeNull();
    expect(parseRate("-1")).toBeNull();
    expect(rateError("vat", "")).toContain("Nhập thuế suất GTGT");
    expect(rateError("pit", "abc")).toContain("Chỉ nhập số");
    expect(rateError("vat", "1")).toBeUndefined();
  });

  it("kỳ: mặc định tháng này, không quá tháng này, tối đa 12 tháng", () => {
    expect(monthsBack("2027-02-10", 3)).toEqual(["2027-02", "2027-01", "2026-12"]);
    expect(ledgerPeriod(null, null, "2026-12-30")).toEqual({ from: "2026-12", to: "2026-12" });
    expect(ledgerPeriod("2026-10", "2026-11", "2026-12-30")).toEqual({ from: "2026-10", to: "2026-11" });
    expect(ledgerPeriod("2027-03", "2027-05", "2026-12-30")).toEqual({ from: "2026-12", to: "2026-12" });
    expect(ledgerPeriod("2024-01", "2026-12", "2026-12-30")).toEqual({ from: "2026-01", to: "2026-12" });
    expect(ledgerPeriod("2026-12", "2026-10", "2026-12-30")).toEqual({ from: "2026-10", to: "2026-10" });
  });
});

describe("số của sổ lấy từ máy chủ", () => {
  it("tham số: kỳ theo tháng thành ngày đầu, ngày cuối; thuế suất % thành phần vạn; kênh, thuế bỏ trống thì không gửi", () => {
    expect(ledgerParams({ from: "2026-02", to: "2026-02", channel: undefined, rates: {} })).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(ledgerParams({ from: "2026-11", to: "2026-12", channel: "web", rates: { vat: 1, pit: 0.5 } })).toEqual({
      from: "2026-11-01",
      to: "2026-12-31",
      channel: ["web"],
      vatRate: 100,
      pitRate: 50,
    });
    expect(ledgerParams({ from: "2028-02", to: "2028-02", channel: undefined, rates: { vat: 1.25 } }).vatRate).toBe(
      125,
    );
  });

  it("kết quả chạy nền: đúng dạng thì nhận, sai một trường thì bỏ", () => {
    const good = soKeToanGia(q({ vatRate: "100" }));
    expect(parseLedger(JSON.parse(JSON.stringify(good)))).toEqual(good);
    expect(parseLedger({ ...good, status: "queued" })).toBeNull();
    expect(parseLedger({ ...good, total: { amount: "1", shipping: 0 } })).toBeNull();
    expect(parseLedger({ ...good, rows: [{ ...good.rows[0], kind: "gift" }] })).toBeNull();
    expect(parseLedger({ ...good, rows: [{ ...good.rows[0], channel: "tiktok" }] })).toBeNull();
    expect(parseLedger(null)).toBeNull();
  });
});

describe("số giả của sổ (dev:gia)", () => {
  it("dòng tổng bằng tổng các dòng, kể cả thuế và phí ship; hàng trả, lần giao bị đảo là số âm", () => {
    const r = soKeToanGia(q({ vatRate: "100", pitRate: "50" }));
    const sum = (f: "amount" | "shipping" | "vat" | "pit") => r.rows.reduce((s, x) => s + (x[f] ?? 0), 0);
    expect(r.rows).toHaveLength(64);
    expect(r.total).toEqual({ amount: sum("amount"), shipping: sum("shipping"), vat: sum("vat"), pit: sum("pit") });
    expect(r.rows.some((x) => x.kind === "return")).toBe(true);
    expect(r.rows.some((x) => x.kind === "reversal")).toBe(true);
    expect(r.rows.every((x) => (x.kind === "sale") === x.amount > 0)).toBe(true);
  });

  it("không có thuế suất thì dòng và tổng không có thuế", () => {
    const r = soKeToanGia(q());
    expect(r.total.vat).toBeUndefined();
    expect(r.rows[0]?.pit).toBeUndefined();
  });

  it("ca khó: tháng rỗng, tháng trả nhiều hơn bán, 12 tháng; lọc kênh", () => {
    expect(soKeToanGia(q({ from: "2025-01-01", to: "2025-01-31" })).rows).toHaveLength(0);
    expect(soKeToanGia(q({ from: "2025-02-01", to: "2025-02-28" })).total.amount).toBeLessThan(0);
    expect(soKeToanGia(q({ from: "2026-01-01" })).rows).toHaveLength(64 * 12);
    expect(soKeToanGia(q({ channels: ["web"] })).rows.every((x) => x.channel === "web")).toBe(true);
  });
});
