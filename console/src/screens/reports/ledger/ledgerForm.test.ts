import { describe, expect, it } from "vitest";
import { soKeToanGia } from "../../../../qa/fakeSoKeToan";
import { holderMissing, ledgerForm, noteOf, type Holder, type Made } from "./ledgerForm";
import { ledgerPrintDoc } from "./ledgerPrint";
import { ledgerOf, type TaxField } from "./ledgerRules";
import { madeOfSaved, saveBody, savedAtText, savedParams } from "./ledgerSaved";
import { ledgerXlsx, sheetRows } from "./ledgerXlsx";

const HOLDER: Holder = {
  name: "Hộ kinh doanh Thời trang Ví Dụ <thử>",
  address: "12 Quang Trung, Hà Đông, Hà Nội",
  taxCode: "0101234567",
  place: "12 Quang Trung",
};

function made(id: string, more: Partial<Made> = {}): Made {
  const ledger = ledgerOf(id);
  const rates: Partial<Record<TaxField, number>> = id === "s2a" ? { vat: 1, pit: 0.5 } : id === "s2b" ? { vat: 1 } : {};
  const result = soKeToanGia({
    from: "2026-12-01",
    to: "2026-12-31",
    channels: [],
    vatRate: rates.vat === undefined ? undefined : String(rates.vat * 100),
    pitRate: rates.pit === undefined ? undefined : String(rates.pit * 100),
  });
  return {
    key: id,
    ledger,
    result,
    from: "2026-12",
    to: "2026-12",
    industry: id === "s1a" ? "" : "Phân phối, cung cấp hàng hóa",
    rates,
    params: `so=${id}`,
    ...more,
  };
}

const sums = (m: Made) =>
  ledgerForm(m, HOLDER, "2027-01-05")
    .lines.filter((l) => l.kind === "sum")
    .map((l) => [l.cells.at(-2), l.cells.at(-1)]);

describe("sổ đã lưu", () => {
  const saved = {
    id: "a",
    ledger: "s2a" as const,
    period: { from: "2026-11-01", to: "2026-12-31" },
    channel: ["web" as const],
    vatRate: 100,
    pitRate: 50,
    industry: "Phân phối, cung cấp hàng hóa",
    rowCount: 0,
    total: { amount: 0, shipping: 0, vat: 0, pit: 0 },
    fullScope: true,
    savedBy: "u",
    savedByName: "Lan",
    savedAt: "2027-01-05T02:14:00Z",
  };

  it("thân yêu cầu lưu: đúng bộ lọc lúc tạo, thuế suất phần vạn, S1a không gửi ngành nghề", () => {
    const q = { from: "2026-11", to: "2026-12", channel: "web" as const, rates: { vat: 1, pit: 0.5 } };
    expect(saveBody({ ledger: ledgerOf("s2a"), industry: "Hàng hóa" }, q)).toEqual({
      ledger: "s2a",
      from: "2026-11-01",
      to: "2026-12-31",
      channel: ["web"],
      vatRate: 100,
      pitRate: 50,
      industry: "Hàng hóa",
    });
    expect(
      saveBody(
        { ledger: ledgerOf("s1a"), industry: "" },
        { from: "2026-12", to: "2026-12", channel: undefined, rates: {} },
      ),
    ).toEqual({ ledger: "s1a", from: "2026-12-01", to: "2026-12-31" });
  });

  it("mở sổ đã lưu: thuế suất về %, bộ lọc để tạo lại; nhiều kênh thì bỏ lọc kênh", () => {
    const report = soKeToanGia({
      from: "2026-11-01",
      to: "2026-12-31",
      channels: ["web"],
      vatRate: "100",
      pitRate: "50",
    });
    const m = madeOfSaved({ saved, report });
    expect(m.rates).toEqual({ vat: 1, pit: 0.5 });
    expect([m.ledger.code, m.from, m.to, m.industry]).toEqual(["S2a", "2026-11", "2026-12", saved.industry]);
    expect(m.result.total).toEqual(report.total);
    expect(m.params).toBe("so=s2a&tu=2026-11&den=2026-12&kenh=web&nganh=hang-hoa&gtgt=1&tncn=0%2C5");
    expect(savedParams({ ...saved, channel: ["web", "facebook"] })).not.toContain("kenh=");
  });

  it("giờ lưu theo giờ Việt Nam", () => {
    expect(savedAtText("2027-01-05T02:14:00Z")).toBe("09:14 ngày 05/01/2027");
  });
});

describe("sổ theo mẫu Thông tư 152", () => {
  it("diễn giải theo loại dòng, không có tên hay SĐT khách", () => {
    expect(noteOf({ kind: "sale", code: "DH1" })).toBe("Bán hàng, đơn DH1");
    expect(noteOf({ kind: "return", code: "TH1" })).toBe("Khách trả hàng, phiếu TH1");
    expect(noteOf({ kind: "reversal", code: "DH1" })).toBe("Hãng hoàn hàng đã báo giao, đơn DH1");
  });

  it("S1a: ba cột, không có số hiệu, một dòng tổng bằng tổng trên màn", () => {
    const m = made("s1a");
    const f = ledgerForm(m, HOLDER, "2027-01-05");
    expect(f.columns).toEqual(["Ngày tháng", "Diễn giải", "Số tiền"]);
    expect(f.formNo).toBe("Mẫu số S1a-HKD");
    expect(f.period).toBe("Tháng 12/2026");
    expect(f.signDate).toBe("Ngày 05 tháng 01 năm 2027");
    expect(f.lines.filter((l) => l.kind === "row")).toHaveLength(m.result.rows.length);
    expect(sums(m)).toEqual([["Tổng cộng", m.result.total.amount]]);
  });

  it("S2a, S2b: thuế là dòng cuối của nhóm ngành nghề, bằng tổng trên màn tới từng đồng", () => {
    const a = made("s2a");
    expect(ledgerForm(a, HOLDER, "2027-01-05").columns).toEqual(["Số hiệu", "Ngày tháng", "Diễn giải", "Số tiền"]);
    expect(ledgerForm(a, HOLDER, "2027-01-05").lines[0]).toEqual({
      kind: "group",
      cells: ["1. Ngành nghề: Phân phối, cung cấp hàng hóa", "", "", ""],
    });
    expect(sums(a)).toEqual([
      ["Tổng cộng (1)", a.result.total.amount],
      ["Thuế GTGT (1%)", a.result.total.vat],
      ["Thuế TNCN (0,5%)", a.result.total.pit],
    ]);
    const b = made("s2b");
    expect(sums(b)).toEqual([
      ["Tổng cộng (1)", b.result.total.amount],
      ["Thuế GTGT (1%)", b.result.total.vat],
    ]);
  });

  it("kỳ nhiều tháng; thiếu tên hộ hoặc mã số thuế thì nhắc", () => {
    expect(ledgerForm(made("s1a", { from: "2026-10" }), HOLDER, "2027-01-05").period).toBe(
      "Từ tháng 10/2026 đến tháng 12/2026",
    );
    expect(holderMissing(HOLDER)).toBe(false);
    expect(holderMissing({ ...HOLDER, taxCode: " " })).toBe(true);
    expect(holderMissing({ ...HOLDER, name: "" })).toBe(true);
  });

  it("bản in: đủ đầu sổ, chỗ ký, tổng; chữ lạ được mã hóa; ô trống thành dòng chấm", () => {
    const m = made("s2a");
    const html = ledgerPrintDoc(ledgerForm(m, HOLDER, "2027-01-05"));
    for (const text of [
      "Hộ, cá nhân kinh doanh:",
      "Mã số thuế:",
      "Mẫu số S2a-HKD",
      "Địa điểm kinh doanh:",
      "Kỳ kê khai: Tháng 12/2026",
      "Đơn vị tính: Đồng Việt Nam",
      "Ngày 05 tháng 01 năm 2027",
      "(Ký, họ tên, đóng dấu)",
      new Intl.NumberFormat("vi-VN").format(m.result.total.amount),
    ]) {
      expect(html).toContain(text);
    }
    expect(html).toContain("Ví Dụ &lt;thử&gt;");
    expect(html).not.toContain("<thử>");
    const blank = ledgerPrintDoc(ledgerForm(m, { name: "", address: "", taxCode: "", place: "" }, "2027-01-05"));
    expect(blank).toContain("<b>Mã số thuế:</b> ……");
  });

  it("tệp Excel: cùng dòng tổng với bản in; là một gói zip đủ năm phần của xlsx", () => {
    const m = made("s2b");
    const f = ledgerForm(m, HOLDER, "2027-01-05");
    const rows = sheetRows(f);
    expect(rows.find((r) => r.cells.includes("Tổng cộng (1)"))?.cells.at(-1)).toBe(m.result.total.amount);
    expect(rows.find((r) => r.cells.includes("Thuế GTGT (1%)"))?.cells.at(-1)).toBe(m.result.total.vat);
    const bytes = ledgerXlsx(f);
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const text = new TextDecoder().decode(bytes);
    for (const part of [
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/styles.xml",
      "xl/worksheets/sheet1.xml",
    ]) {
      expect(text).toContain(part);
    }
    expect(text).toContain("Ví Dụ &lt;thử&gt;");
    expect(text).toContain(`<v>${String(m.result.total.amount)}</v>`);
  });
});
