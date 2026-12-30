// Tệp Excel của sổ, dựng ngay trên trình duyệt cho bản số giả (plan ke-toan.md việc 2). Việc 3 máy chủ xuất tệp
// (như báo cáo bán hàng) thì xóa tệp này. Chỉ đủ cho một trang tính: chữ, số tiền, chữ đậm, gộp ô, độ rộng cột.
import type { LedgerForm } from "./ledgerForm";

type Cell = string | number | null;
interface Row {
  cells: readonly Cell[];
  bold?: boolean;
  /** Gộp cả dòng thành một ô. */
  wide?: boolean;
}

const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
const esc = (text: string) => text.replace(/[&<>]/gu, (c) => ESCAPES[c] ?? c);
const colName = (i: number) => String.fromCharCode(65 + i);

/** Các dòng của trang tính theo mẫu sổ: đầu sổ, bảng, chỗ ký. */
export function sheetRows(f: LedgerForm): Row[] {
  const n = f.columns.length;
  const wide = (text: string, bold = false): Row => ({ cells: [text], wide: true, bold });
  const rows: Row[] = [
    wide(`Hộ, cá nhân kinh doanh: ${f.holder.name}`),
    wide(`Địa chỉ: ${f.holder.address}`),
    wide(`Mã số thuế: ${f.holder.taxCode}`),
    wide(`${f.formNo} (Kèm theo Thông tư số 152/2025/TT-BTC)`),
    wide(f.title, true),
    wide(`Địa điểm kinh doanh: ${f.holder.place}`),
    wide(`Kỳ kê khai: ${f.period}`),
    wide(`Đơn vị tính: ${f.unit}`),
    { cells: f.columns, bold: true },
  ];
  for (const l of f.lines) {
    if (l.kind === "group") rows.push(wide(String(l.cells[0] ?? ""), true));
    else rows.push({ cells: l.cells, bold: l.kind === "sum" });
  }
  rows.push({ cells: Array.from({ length: n }, () => null) }, wide(f.signDate), wide(f.signer, true));
  return rows;
}

function sheetXml(rows: readonly Row[], widths: readonly number[]): string {
  const last = colName(widths.length - 1);
  const merges: string[] = [];
  const body = rows
    .map((row, r) => {
      const at = String(r + 1);
      if (row.wide === true) merges.push(`<mergeCell ref="A${at}:${last}${at}"/>`);
      const cells = row.cells
        .map((v, c) => {
          if (v === null || v === "") return "";
          const ref = `${colName(c)}${at}`;
          if (typeof v === "number")
            return `<c r="${ref}" s="${row.bold === true ? "3" : "2"}"><v>${String(v)}</v></c>`;
          const style = row.bold === true ? ' s="1"' : "";
          return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
        })
        .join("");
      return `<row r="${at}">${cells}</row>`;
    })
    .join("");
  const cols = widths.map(
    (w, i) => `<col min="${String(i + 1)}" max="${String(i + 1)}" width="${String(w)}" customWidth="1"/>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols.join("")}</cols><sheetData>${body}</sheetData><mergeCells count="${String(merges.length)}">${merges.join("")}</mergeCells></worksheet>`;
}

const NS = "http://schemas.openxmlformats.org";
const STYLES = `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="${NS}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Times New Roman"/></font><font><b/><sz val="11"/><name val="Times New Roman"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf fontId="0"/><xf fontId="1" applyFont="1"/><xf fontId="0" numFmtId="3" applyNumberFormat="1"/><xf fontId="1" numFmtId="3" applyFont="1" applyNumberFormat="1"/></cellXfs></styleSheet>`;
const FILES: readonly (readonly [string, string])[] = [
  [
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  ],
  [
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  ],
  [
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="So" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  ],
  [
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  ],
  ["xl/styles.xml", STYLES],
];

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Gói zip không nén: đủ cho Excel, Numbers đọc. */
function zip(files: readonly (readonly [string, string])[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const header = (sig: number, extra: number, name: Uint8Array, data: Uint8Array, at?: number) => {
    const local = at === undefined;
    const h = new DataView(new ArrayBuffer((local ? 30 : 46) + name.length));
    let p = 0;
    const u16 = (v: number) => {
      h.setUint16(p, v, true);
      p += 2;
    };
    const u32 = (v: number) => {
      h.setUint32(p, v, true);
      p += 4;
    };
    u32(sig);
    if (!local) u16(20);
    u16(20);
    u16(extra); // bit 11: tên tệp là UTF-8
    u16(0); // không nén
    u16(0);
    u16(0x21); // 01/01/1980
    u32(crc32(data));
    u32(data.length);
    u32(data.length);
    u16(name.length);
    u16(0);
    if (!local) {
      u16(0);
      u16(0);
      u16(0);
      u32(0);
      u32(at);
    }
    new Uint8Array(h.buffer).set(name, p);
    return new Uint8Array(h.buffer);
  };
  for (const [path, text] of files) {
    const name = enc.encode(path);
    const data = enc.encode(text);
    const local = header(0x04034b50, 0x0800, name, data);
    central.push(header(0x02014b50, 0x0800, name, data, offset));
    parts.push(local, data);
    offset += local.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let at = 0;
  for (const c of all) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export function ledgerXlsx(f: LedgerForm): Uint8Array {
  const widths = f.columns.length === 3 ? [14, 58, 18] : [16, 14, 46, 18];
  return zip([...FILES, ["xl/worksheets/sheet1.xml", sheetXml(sheetRows(f), widths)]]);
}

/** Tải tệp về máy. */
export function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(
    new Blob([bytes.slice()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
