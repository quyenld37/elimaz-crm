// Bản in khổ A4 của sổ kế toán, dựng từ ledgerForm. Trả về một trang HTML để đặt vào khung xem trước rồi in.
import type { LedgerForm } from "./ledgerForm";

const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = (text: string) => text.replace(/[&<>"]/gu, (c) => ESCAPES[c] ?? c);
const NUM = new Intl.NumberFormat("vi-VN");
/** Ô chưa có ở Cài đặt: để dòng chấm cho người ký điền tay. */
const orDots = (text: string) => (text.trim() === "" ? "…………………………" : esc(text));

const CSS = `
@page{size:A4;margin:15mm}
*{box-sizing:border-box}
body{margin:0;padding:12px;font:13px/1.45 "Times New Roman",Times,serif}
.dau{display:flex;justify-content:space-between;gap:24px}
.mau{text-align:center;max-width:46%}
h1{margin:18px 0 6px;text-align:center;font-size:17px}
.giua{text-align:center}
table{width:100%;margin-top:10px;border-collapse:collapse}
th,td{border:1px solid;padding:3px 6px;vertical-align:top}
thead{display:table-header-group}
tr{break-inside:avoid}
.so{text-align:right;white-space:nowrap}
.dam td{font-weight:bold}
.ky{margin-top:18px;margin-left:55%;text-align:center;break-inside:avoid}
.ky i{display:block;margin-bottom:70px}
@media screen{body{zoom:.9}}
`;

export function ledgerPrintDoc(f: LedgerForm): string {
  const last = f.columns.length - 1;
  const cell = (v: string | number, i: number) =>
    typeof v === "number"
      ? `<td class="so">${NUM.format(v)}</td>`
      : `<td${i === last ? ' class="so"' : ""}>${esc(v)}</td>`;
  const body = f.lines
    .map((l) =>
      l.kind === "group"
        ? `<tr class="dam"><td colspan="${String(f.columns.length)}">${esc(String(l.cells[0] ?? ""))}</td></tr>`
        : `<tr${l.kind === "sum" ? ' class="dam"' : ""}>${l.cells.map(cell).join("")}</tr>`,
    )
    .join("");
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(f.title)}</title><style>${CSS}</style></head><body>
<div class="dau"><div><b>Hộ, cá nhân kinh doanh:</b> ${orDots(f.holder.name)}<br><b>Địa chỉ:</b> ${orDots(f.holder.address)}<br><b>Mã số thuế:</b> ${orDots(f.holder.taxCode)}</div>
<div class="mau"><b>${esc(f.formNo)}</b><br>(Kèm theo Thông tư số 152/2025/TT-BTC của Bộ trưởng Bộ Tài chính)</div></div>
<h1>${esc(f.title)}</h1>
<div class="giua">Địa điểm kinh doanh: ${orDots(f.holder.place)}</div>
<div class="giua">Kỳ kê khai: ${esc(f.period)}</div>
<div class="so">Đơn vị tính: ${esc(f.unit)}</div>
<table><thead><tr>${f.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>
<div class="ky">${esc(f.signDate)}<br><b>${esc(f.signer)}</b><i>(Ký, họ tên, đóng dấu)</i></div>
</body></html>`;
}
