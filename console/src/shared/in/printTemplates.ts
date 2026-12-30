// Mẫu gốc của các phiếu in: mọi khổ giấy nằm ở tệp này, dữ liệu vào bằng từ khóa, không trộn với màn hình. Shop sửa ở
// Cài đặt → Mẫu in thì chỉ `body` và số bản đổi (shopTemplates.ts); kiểu chữ, khổ giấy vẫn ở đây.
// Từ khóa: {{ten}} chữ thường (tự lọc ký tự HTML); {{{ten}}} hình mã vạch, mã QR; {{#ten}}…{{/ten}} lặp theo danh sách,
// hoặc hiện khi có chữ.
export type Values = Readonly<Record<string, string | readonly Readonly<Record<string, string>>[]>>;

const HTML: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "{": "&#123;",
};
const escape = (s: string) => s.replace(/[&<>"'{]/gu, (c) => HTML[c] ?? c);

export function fill(template: string, values: Values): string {
  const text = (k: string) => {
    const v = values[k];
    return typeof v === "string" ? v : "";
  };
  return template
    .replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/gu, (_, k: string, inner: string) => {
      const v = values[k];
      if (v === undefined || v === "") return "";
      return typeof v === "string" ? fill(inner, values) : v.map((row) => fill(inner, { ...values, ...row })).join("");
    })
    .replace(/\{\{\{(\w+)\}\}\}|\{\{(\w+)\}\}/gu, (_, raw: string | undefined, k: string | undefined) =>
      raw === undefined ? escape(text(k ?? "")) : text(raw),
    );
}

/** Loại phiếu máy chủ đang lưu mẫu của shop (PrintKind của API). */
export type SavedPrintKey = "a4" | "a5" | "a4x4" | "k80" | "nhan" | "tra";
/** "hoadon": Hóa đơn bán lẻ của quầy. Hợp đồng API chưa có loại này, nên mới in bằng mẫu gốc (kenh-ban.md, việc A9). */
export type PrintKey = SavedPrintKey | "hoadon";

export interface PrintKind {
  key: PrintKey;
  text: string;
  /** Bề ngang tờ giấy, mm: để thu nhỏ bản xem trước. */
  width: number;
  /** Khổ giấy của @page; "cuon": giấy cuộn, dài theo nội dung. */
  page: string;
  /** Số phiếu trên một tờ. */
  perSheet: number;
  css: string;
  body: string;
  /** Số bản in của mỗi đơn, mặc định 1. */
  copies?: number;
}

const BARCODE = `{{#coMa}}<div class="vach">{{{maVach}}}</div><div class="ma">{{maVanDon}}</div>{{/coMa}}{{#chuaGui}}<div class="trong">Chưa gửi hãng, chưa có mã vận đơn</div>{{/chuaGui}}`;

const SPX_CSS = `
.phieu{border:.4mm solid black;display:flex;flex-direction:column;font-size:3.6mm;line-height:1.35}
.phieu>*+*{border-top:.3mm solid black}
.o{padding:2mm 3mm}.hai{display:grid;grid-template-columns:1fr 1fr}.hai>*+*{border-left:.3mm solid black}
.dau{display:flex;justify-content:space-between;align-items:center;gap:4mm}
.logo{font-size:7mm;font-weight:800;line-height:1.1}.chia{font-size:11mm;font-weight:800;text-align:center;line-height:1.2}
.vach{height:16mm}.ma{text-align:center;font-weight:700;letter-spacing:.3mm}.ngoai{text-align:center;font-weight:700}
.hang{flex:1;display:grid;grid-template-columns:1fr 30mm;gap:3mm}.qr{width:30mm;height:30mm}
.thu{font-size:4.6mm;font-weight:800}.nho{font-size:3mm}`;

const SPX_BODY = `
<section class="phieu">
  <div class="o dau"><div class="logo">SPX Express</div><div>ID đơn: <b>{{maDon}}</b></div></div>
  <div class="o">${BARCODE}</div>
  <div class="hai"><div class="chia">{{maChia}}</div><div class="chia">{{maKhuVuc}}</div></div>
  <div class="hai">
    <div class="o"><b>Từ:</b> {{tenShop}}<br>{{diaChiShop}}<br>{{sdtShop}}</div>
    <div class="o"><b>Đến:</b> <b>{{tenKhach}}</b><br>{{diaChi}}<br><b>{{sdt}}</b></div>
  </div>
  <div class="o ngoai">ĐƠN NGOÀI SÀN</div>
  <div class="o hang">
    <div><b>Nội dung hàng (tổng SL: {{tongSL}})</b>{{#sanPham}}<div>{{stt}}. {{ma}} - {{ten}}, SL: {{sl}}</div>{{/sanPham}}</div>
    <div><div class="qr">{{{maQR}}}</div>{{#maChiaTra}}<div class="nho">Trả hàng: <b>{{maChiaTra}}</b></div>{{/maChiaTra}}</div>
  </div>
  <div class="o"><b>Chỉ dẫn giao hàng:</b> {{xemHang}}{{#ghiChu}}. {{ghiChu}}{{/ghiChu}}</div>
  <div class="hai">
    <div class="o">Tiền thu người nhận:<div class="thu">XEM TRÊN ỨNG DỤNG TÀI XẾ</div></div>
    <div class="o">Ngày đặt: {{ngayDat}}<br>Khối lượng: {{khoiLuong}}<br><span class="nho">Chữ ký người nhận:</span></div>
  </div>
</section>`;

const A5_CSS = `${SPX_CSS} .phieu{width:134mm;min-height:194mm}`;
const A5: PrintKind = {
  key: "a5",
  text: "Khổ A5",
  width: 148,
  page: "148mm 210mm",
  perSheet: 1,
  css: A5_CSS,
  body: SPX_BODY,
};
const A4: PrintKind = {
  ...A5,
  key: "a4",
  text: "Khổ A4",
  width: 210,
  page: "210mm 297mm",
  css: `${SPX_CSS} .phieu{width:196mm;min-height:200mm;font-size:4.4mm}.vach{height:22mm}.chia{font-size:15mm}`,
};
const A4X4: PrintKind = {
  ...A4,
  key: "a4x4",
  text: "In 4 phiếu gửi 1 trang A4",
  perSheet: 4,
  css: `${SPX_CSS} .to{display:grid;grid-template-columns:96mm 96mm;grid-auto-rows:139mm;gap:4mm}
.phieu{overflow:hidden;font-size:2.8mm}.o{padding:1.2mm 2mm}.logo{font-size:5mm}.vach{height:10mm}.chia{font-size:7mm}
.hang{grid-template-columns:1fr 20mm;overflow:hidden;min-height:0}.qr{width:20mm;height:20mm}.thu{font-size:3mm}.nho{font-size:2.4mm}`,
};
const K80: PrintKind = {
  key: "k80",
  text: "Khổ 80mm",
  width: 80,
  page: "cuon",
  perSheet: 1,
  css: `
.to{padding:3mm 4mm}.phieu{width:72mm;font-size:3.4mm;line-height:1.35}
.shop{text-align:center;font-size:5mm;font-weight:800}.giua{text-align:center}.vach{height:14mm}.ma{text-align:center;font-weight:700}
.tong{text-align:center;font-size:5mm;font-weight:800;margin:2mm 0}.ke{border-top:.3mm dashed black;margin:2mm 0;padding-top:2mm}
table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:.8mm 0}th:nth-child(n+2),td:nth-child(n+2){text-align:right;padding-left:2mm;white-space:nowrap}`,
  body: `
<section class="phieu">
  <div class="shop">{{tenShop}}</div>
  <div class="giua">Đơn {{maDon}} · {{ngayDat}}</div>
  ${BARCODE}
  <div class="tong">Tổng thu: {{tienThu}}</div>
  <div class="ke"><b>Người gửi:</b> {{tenShop}}{{#sdtShop}} - {{sdtShop}}{{/sdtShop}}<br>{{diaChiShop}}</div>
  <div class="ke"><b>Người nhận:</b> {{tenKhach}} - <b>{{sdt}}</b><br>{{diaChi}}</div>
  <table class="ke"><thead><tr><th>Sản phẩm</th><th>SL</th><th>Giá</th></tr></thead>
  <tbody>{{#sanPham}}<tr><td>{{ten}}</td><td>{{sl}}</td><td>{{gia}}</td></tr>{{/sanPham}}</tbody></table>
  {{#ghiChu}}<div class="ke">Ghi chú: {{ghiChu}}</div>{{/ghiChu}}
</section>`,
};
const NHAN: PrintKind = {
  key: "nhan",
  text: "In nhãn",
  width: 105,
  page: "105mm 60mm",
  perSheet: 1,
  css: `
.to{padding:1.5mm}.phieu{width:102mm;height:57mm;border:.3mm solid black;font-size:2.35mm;line-height:1.25;display:grid;grid-template-rows:auto auto 1fr auto;overflow:hidden}
.phieu>*+*{border-top:.25mm solid black}.o{padding:.8mm 1.5mm;overflow:hidden}
.dau{display:grid;grid-template-columns:24mm 1fr 24mm;align-items:center;gap:2mm}.logo{font-size:4mm;font-weight:800;line-height:1.05}
.vach{height:7mm}.ma{text-align:center;font-weight:700;font-size:2.7mm}.trong{text-align:center;font-weight:700}
.hai{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:minmax(0,1fr);min-height:0;overflow:hidden}.hai>*+*{border-left:.25mm solid black}
.chia{font-size:4.4mm;font-weight:800}.thu{font-size:3.6mm;font-weight:800}.ky{text-align:center}`,
  body: `
<section class="phieu">
  <div class="o dau"><div class="logo">SPX Express</div><div>${BARCODE}</div><div>Mã đơn<br><b>{{maDon}}</b><div class="chia">{{maChia}}</div></div></div>
  <div class="hai">
    <div class="o"><b>Từ:</b> {{tenShop}}{{#sdtShop}} - {{sdtShop}}{{/sdtShop}}<br>{{diaChiShop}}</div>
    <div class="o"><b>Đến:</b> <b>{{tenKhach}}</b> - <b>{{sdt}}</b><br>{{diaChi}}</div>
  </div>
  <div class="hai">
    <div class="o"><b>Hàng hóa (tổng SL: {{tongSL}})</b>{{#sanPham}}<div>{{ten}}, SL: {{sl}}</div>{{/sanPham}}</div>
    <div class="o">Tiền thu: <span class="thu">{{tienThu}}</span><br>{{xemHang}}{{#ghiChu}}<br>Ghi chú: {{ghiChu}}{{/ghiChu}}</div>
  </div>
  <div class="hai">
    <div class="o">Khối lượng: {{khoiLuong}}<br>Chuyển hoàn sau 3 lần phát. Lưu kho tối đa 5 ngày.</div>
    <div class="o ky">Chữ ký người nhận<br><br><br></div>
  </div>
</section>`,
};

/** Các kiểu ở nút In đơn, tên và thứ tự như Nhanh. */
export const ORDER_KINDS: readonly PrintKind[] = [A4, A5, K80, A4X4, NHAN];

export const RETURN_KIND_PRINT: PrintKind = {
  key: "tra",
  text: "Phiếu trả hàng A5",
  width: 148,
  page: "148mm 210mm",
  perSheet: 1,
  css: `
.phieu{width:134mm;font-size:3.6mm;line-height:1.45}h1{font-size:6mm;text-align:center;margin:3mm 0 1mm}.giua{text-align:center}
table{width:100%;border-collapse:collapse;margin:3mm 0}th,td{border:.3mm solid black;padding:1.2mm 2mm;text-align:left}th:nth-child(n+3),td:nth-child(n+3){text-align:right;white-space:nowrap}
.tong{text-align:right}.ky{display:grid;grid-template-columns:1fr 1fr;text-align:center;margin-top:8mm;padding-bottom:20mm}`,
  body: `
<section class="phieu">
  <b>{{tenShop}}</b><br>{{diaChiShop}}{{#sdtShop}} · {{sdtShop}}{{/sdtShop}}
  <h1>Phiếu trả hàng</h1><div class="giua">{{maPhieu}} · {{ngay}} · Đơn gốc {{maDon}}</div>
  <p>Khách hàng: <b>{{tenKhach}}</b> - {{sdt}}</p>
  <table><thead><tr><th>STT</th><th>Sản phẩm</th><th>SL</th><th>Giá bán</th><th>Tiền trả</th></tr></thead>
  <tbody>{{#sanPham}}<tr><td>{{stt}}</td><td>{{ten}}</td><td>{{sl}}</td><td>{{gia}}</td><td>{{tien}}</td></tr>{{/sanPham}}</tbody></table>
  <div class="tong">Phí trả hàng: {{phi}}<br><b>Cần trả khách: {{tong}}</b></div>
  {{#ghiChu}}<p>Ghi chú: {{ghiChu}}</p>{{/ghiChu}}
  <div class="ky"><div>Khách hàng</div><div>Nhân viên</div></div>
</section>`,
};

/** Hóa đơn bán lẻ in sau khi lưu ở quầy và ở nút In lại (docs/plan/kenh-ban.md, việc A7): giấy nhiệt 80 mm. */
export const BILL_KIND_PRINT: PrintKind = {
  key: "hoadon",
  text: "Khổ 80mm",
  width: 80,
  page: "cuon",
  perSheet: 1,
  css: `
.to{padding:3mm 4mm}.phieu{width:72mm;font-size:3.4mm;line-height:1.4;overflow-wrap:anywhere}
.shop{text-align:center;font-size:5mm;font-weight:800}.giua{text-align:center}h1{font-size:4.4mm;text-align:center;margin:2mm 0 0}
.ke{border-top:.3mm dashed black;margin-top:2mm;padding-top:2mm}table{width:100%;border-collapse:collapse}
th,td{text-align:right;vertical-align:top;padding:.6mm 0 .6mm 2mm;white-space:nowrap}
th:first-child,td:first-child{text-align:left;padding-left:0;white-space:normal}
.ten td{font-weight:600;padding-bottom:0}.mon td{padding-top:0}.tong td{font-size:4.4mm;font-weight:800}`,
  body: `
<section class="phieu">
  <div class="shop">{{tenShop}}</div>
  <div class="giua">{{diaChiShop}}{{#sdtShop}}<br>ĐT: {{sdtShop}}{{/sdtShop}}</div>
  <h1>Hóa đơn bán lẻ</h1>
  <div class="giua">{{maHoaDon}} · {{ngayGio}}</div>
  <div class="ke">Người bán: {{nguoiBan}}<br>Khách hàng: {{tenKhach}}</div>
  <table class="ke"><thead><tr><th style="white-space:nowrap">Sản phẩm</th><th>SL</th><th>Giá</th><th>Thành tiền</th></tr></thead>
  <tbody>{{#sanPham}}<tr class="ten"><td colspan="4">{{stt}}. {{ten}}</td></tr><tr class="mon"><td>{{phanLoai}}</td><td>{{sl}}</td><td>{{gia}}</td><td>{{tien}}</td></tr>{{#giam}}<tr class="mon"><td colspan="4">Chiết khấu: -{{giam}}</td></tr>{{/giam}}{{/sanPham}}</tbody></table>
  <table class="ke"><tbody>
  <tr><td>Tổng tiền ({{tongSL}} món)</td><td>{{tongTien}}</td></tr>{{#chietKhau}}<tr><td>Chiết khấu hóa đơn</td><td>-{{chietKhau}}</td></tr>{{/chietKhau}}{{#giamMa}}<tr><td>Mã giảm giá {{maGiam}}</td><td>-{{giamMa}}</td></tr>{{/giamMa}}
  <tr class="tong"><td>Tổng thanh toán</td><td>{{tong}}</td></tr>{{#thanhToan}}<tr><td>{{cach}}</td><td>{{soTien}}</td></tr>{{/thanhToan}}{{#khachDua}}<tr><td>Khách đưa</td><td>{{khachDua}}</td></tr>{{/khachDua}}{{#tienThua}}<tr><td>Tiền thừa</td><td>{{tienThua}}</td></tr>{{/tienThua}}
  </tbody></table>
  {{#ghiChu}}<div class="ke">Ghi chú: {{ghiChu}}</div>{{/ghiChu}}
  <div class="ke giua">Đổi hàng trong 7 ngày, hàng còn nguyên tem, kèm hóa đơn này.<br><b>Cảm ơn quý khách, hẹn gặp lại!</b></div>
</section>`,
};

const BASE = `
*{box-sizing:border-box}body{margin:0;font-family:"Be Vietnam Pro",Arial,sans-serif;color:black}
svg{display:block;width:100%;height:100%}.trong{text-align:center;font-weight:700;padding:3mm 0}
@media screen{html{background:gainsboro}body{padding:4mm 0}.to{background:white;margin:0 auto 4mm;overflow:hidden}}
@media print{.to{break-after:page;break-inside:avoid}.to:last-child{break-after:auto}}`;

/**
 * Đầu tài liệu của một phiếu; ô soạn mẫu dùng chung để trông như phiếu in. CSP: mẫu do shop soạn nên dù có lọt mã hay ảnh
 * ngoài thì trình duyệt cũng không chạy, không tải (ảnh kèm SĐT khách trong đường dẫn là lộ ra ngoài).
 */
export function printHead(kind: PrintKind, extra = ""): string {
  const small = kind.page === "cuon" || kind.key === "nhan";
  const page = kind.page === "cuon" ? "" : `@page{size:${kind.page};margin:0}`;
  return `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>${kind.text}</title><style>${BASE}${page}${small ? "" : ".to{padding:7mm}"}${kind.css}${extra}</style>`;
}

/**
 * Đơn shop tự giao dùng chung mẫu SPX, kể cả mẫu shop đã sửa: đổi tên hãng, và in số tiền thu vì người của shop không có
 * ứng dụng tài xế để xem.
 */
const bodyOf = (kind: PrintKind, v: Values) =>
  (v.tuGiao ?? "") === ""
    ? kind.body
    : kind.body.replaceAll("SPX Express", "Shop tự giao").replaceAll("XEM TRÊN ỨNG DỤNG TÀI XẾ", "{{tienThu}}");

/** Tài liệu HTML đầy đủ của các phiếu, để vẽ trong khung riêng (không dính kiểu chữ của màn). */
export function printDoc(kind: PrintKind, items: readonly Values[]): string {
  const all = items.flatMap((v) => Array.from({ length: kind.copies ?? 1 }, () => v));
  const sheets: string[] = [];
  for (let i = 0; i < all.length; i += kind.perSheet) {
    const inner = all.slice(i, i + kind.perSheet).map((v) => fill(bodyOf(kind, v), v));
    sheets.push(`<div class="to" style="width:${String(kind.width)}mm">${inner.join("")}</div>`);
  }
  return `<!doctype html><html lang="vi"><head>${printHead(kind)}</head><body>${sheets.join("")}</body></html>`;
}
