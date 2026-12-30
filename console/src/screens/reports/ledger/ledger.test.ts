import { describe, expect, it } from "vitest";
import { demoLedger, type DemoQuery } from "./ledgerDemo";
import { LEDGERS, ledgerColumns, ledgerOf, ledgerPeriod, monthsBack, parseRate, rateError } from "./ledgerRules";

const q = (more: Partial<DemoQuery> = {}): DemoQuery => ({
  from: "2026-12",
  to: "2026-12",
  channel: "",
  rates: {},
  today: "2026-12-30",
  sample: null,
  known: [],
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

describe("số giả của sổ", () => {
  it("dòng tổng bằng tổng các dòng, kể cả thuế; hàng trả lại là số âm", () => {
    const r = demoLedger(q({ rates: { vat: 1, pit: 0.5 } }));
    const sum = (f: "amount" | "vat" | "pit") => r.rows.reduce((s, x) => s + (x[f] ?? 0), 0);
    expect(r.rows).toHaveLength(64);
    expect(r.total).toEqual({ amount: sum("amount"), vat: sum("vat"), pit: sum("pit") });
    expect(r.rows.some((x) => x.kind === "return")).toBe(true);
    expect(r.rows.every((x) => (x.kind === "return") === x.amount < 0)).toBe(true);
    expect(r.rows.every((x) => x.date <= "2026-12-30")).toBe(true);
  });

  it("sổ không có ô thuế thì dòng và tổng không có thuế", () => {
    const r = demoLedger(q());
    expect(r.total).toEqual({ amount: r.total.amount });
    expect(r.rows[0]?.vat).toBeUndefined();
  });

  it("ca khó: 0, 3, 5.000 chứng từ; trả nhiều hơn bán; 12 tháng", () => {
    expect(demoLedger(q({ sample: "0" })).rows).toHaveLength(0);
    expect(demoLedger(q({ sample: "3" })).rows).toHaveLength(3);
    expect(demoLedger(q({ sample: "5000" })).rows).toHaveLength(5000);
    expect(demoLedger(q({ sample: "tra" })).total.amount).toBeLessThan(0);
    expect(demoLedger(q({ from: "2026-01" })).rows).toHaveLength(64 * 12);
  });

  it("lọc kênh bán; đơn có thật gắn vào dòng cùng loại", () => {
    const r = demoLedger(
      q({
        channel: "Zalo",
        known: [
          { id: "a", code: "DH26004812", isReturn: false },
          { id: "b", code: "DH26004700", isReturn: true },
        ],
      }),
    );
    expect(r.rows.every((x) => x.channel === "Zalo")).toBe(true);
    const all = demoLedger(q({ known: [{ id: "b", code: "DH26004700", isReturn: true }] }));
    expect(all.rows.find((x) => x.orderId === "b")?.kind).toBe("return");
  });
});
