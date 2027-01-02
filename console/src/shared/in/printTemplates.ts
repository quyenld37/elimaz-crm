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
export type PrintKey = "a4" | "a5" | "a4x4" | "k80" | "nhan" | "tra" | "hoadon";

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

// Bố cục bốn phiếu chép từ Nhanh (đơn 02/01/2027, chưa gửi hãng). Nhanh để trống chỗ mã khi chưa gửi; có mã thì mã vạch,
// mã QR, mã chia nằm vào đúng các ô trống đó. Nhãn không có mã QR: 60 mm không đủ chỗ, địa chỉ dài là mã bị cắt.
const BARCODE = `{{#coMa}}<div class="vach">{{{maVach}}}</div><div class="ma">{{maVanDon}}</div>{{/coMa}}`;
/** Khổ nhỏ của Nhanh luôn có mã vạch: chưa gửi hãng thì là mã đơn. */
const BARCODE_ANY = `${BARCODE}{{#chuaGui}}<div class="vach">{{{maVachDon}}}</div><div class="ma">{{maDon}}</div>{{/chuaGui}}`;
const QR = `{{#coMa}}<div class="qr">{{{maQR}}}</div><div class="nho">{{#maChia}}Mã chia: <b>{{maChia}}</b>{{/maChia}}{{#maKhuVuc}} {{maKhuVuc}}{{/maKhuVuc}}{{#maChiaTra}}<br>Trả hàng: <b>{{maChiaTra}}</b>{{/maChiaTra}}</div>{{/coMa}}`;

const LOGO_CSS = `.logo{color:#ee4d2d;font-size:7mm;font-weight:900;font-style:italic;line-height:1.1}`;

const SPX_CSS = `
.phieu{border:.3mm solid black;font-size:3.5mm;line-height:1.6}
.phieu>*+*{border-top:.3mm dashed black}
.o{padding:1.2mm 1.5mm}.hai{display:grid;grid-template-columns:1fr 1fr}.hai>*+*{border-left:.3mm dashed black}
.dau{display:grid;grid-template-columns:1fr 1fr;align-items:center;padding:4mm 1.5mm}${LOGO_CSS}
.chia{min-height:3mm;font-size:11mm;font-weight:800;text-align:center;line-height:1.2}
.vach{height:16mm}.ma{text-align:center;font-weight:700;letter-spacing:.3mm}
.ngoai{text-align:center;font-weight:700;font-size:6mm;line-height:1.5}.mon{padding-left:2.5mm}
.qr{width:30mm;height:30mm;margin:0 auto}.nho{text-align:center;font-size:3mm}
.ngay{text-align:center;font-size:5mm}.thu{font-size:5mm;font-weight:700}.khong{border-left:0!important}`;

const SPX_BODY = `
<section class="phieu">
  <div class="dau"><div class="logo">SPX Express</div><div>ID đơn hàng: <b>{{maDon}}</b><br>Mã vận đơn: <b>{{maVanDon}}</b></div></div>
  <div class="o">${BARCODE}</div>
  <div class="hai"><div class="chia">{{maChia}}</div><div class="chia">{{maKhuVuc}}</div></div>
  <div class="hai">
    <div class="o"><b>Từ:</b> {{tenShop}}<br>{{sdtShop}}<br>{{diaChiShop}}</div>
    <div class="o"><b>Đến:</b> {{tenKhach}}<br>{{sdt}}<br>{{diaChi}}</div>
  </div>
  <div class="ngoai">ĐƠN NGOÀI SÀN</div>
  <div class="hai">
    <div class="o">Nội dung hàng{{#sanPham}}<div class="mon">{{ma}} - {{ten}}, SL: {{sl}}</div>{{/sanPham}}</div>
    <div class="o">{{#coMa}}<div class="qr">{{{maQR}}}</div>{{/coMa}}{{#maChiaTra}}<div class="nho">Trả hàng: <b>{{maChiaTra}}</b></div>{{/maChiaTra}}</div>
  </div>
  <div class="hai">
    <div class="o"><b>Chỉ dẫn giao hàng:</b><div class="mon"><b>{{xemHang}}</b>{{#ghiChu}}, {{ghiChu}}{{/ghiChu}}</div></div>
    <div class="o">Ngày đặt hàng:<div class="ngay">{{ngayDat}}</div></div>
  </div>
  <div class="hai">
    <div class="o">Tiền thu người nhận:<div class="thu">XEM TRÊN ỨNG DỤNG TÀI XẾ</div></div>
    <div class="o khong">Khối lượng: {{khoiLuong}}</div>
  </div>
</section>`;

const A5: PrintKind = {
  key: "a5",
  text: "Khổ A5",
  width: 148,
  page: "148mm 210mm",
  perSheet: 1,
  css: `${SPX_CSS} .phieu{width:134mm}.thu{font-size:4.2mm}`,
  body: SPX_BODY,
};
const A4: PrintKind = {
  ...A5,
  key: "a4",
  text: "Khổ A4",
  width: 210,
  page: "210mm 297mm",
  css: `${SPX_CSS} .phieu{width:196mm}.vach{height:20mm}.logo{font-size:9mm}`,
};
const A4X4: PrintKind = {
  key: "a4x4",
  text: "In 4 phiếu gửi 1 trang A4",
  width: 210,
  page: "210mm 297mm",
  perSheet: 4,
  css: `
.to{display:grid;grid-template-columns:96mm 96mm;grid-template-rows:139mm 139mm;gap:4mm;align-items:start}
.phieu{border:.3mm solid black;font-size:3.1mm;line-height:1.45;max-height:139mm;display:flex;flex-direction:column;overflow:hidden}
.phieu>*{flex-shrink:0}.phieu>*+*{border-top:.3mm dashed black}
.o{padding:1mm 1.5mm}.hai{display:grid;grid-template-columns:1fr 1fr}.phieu>.hang{flex-shrink:1;min-height:0;overflow:hidden}.hang>*+*{border-left:.3mm dashed black}
${LOGO_CSS}.logo{font-size:5.5mm}.vach{height:10mm}.ma{text-align:center;letter-spacing:.2mm}.mon{padding-left:2.5mm}
.qr{width:24mm;height:24mm;margin:0 auto}.nho{text-align:center;font-size:2.8mm}.thu{font-size:4.6mm;font-weight:800;padding-left:3mm}
.ky{border:.3mm solid black;height:20mm;margin-top:1.5mm;text-align:center;font-weight:700}`,
  body: `
<section class="phieu">
  <div class="hai">
    <div class="o logo">SPX Express</div>
    <div class="o">${BARCODE_ANY}ID đơn hàng: <b>{{maDon}}</b></div>
  </div>
  <div class="hai">
    <div class="o"><b>Từ: {{tenShop}} {{sdtShop}}</b><br>{{diaChiShop}}</div>
    <div class="o"><b>Đến: {{tenKhach}}<br>{{sdt}}</b><br>{{diaChi}}</div>
  </div>
  <div class="hai hang">
    <div class="o">${QR}</div>
    <div class="o">Hàng hóa (Tổng SL: {{tongSL}}){{#sanPham}}<div class="mon">{{ten}}, SL: {{sl}}</div>{{/sanPham}}</div>
  </div>
  <div class="hai">
    <div class="o">Tiền thu người nhận:<div class="thu">{{tienThu}}</div><b>{{xemHang}}</b>{{#ghiChu}}<br>{{ghiChu}}{{/ghiChu}}</div>
    <div class="o">Khối lượng: {{khoiLuong}}<div class="ky">Chữ ký người nhận</div></div>
  </div>
</section>`,
};
const K80: PrintKind = {
  key: "k80",
  text: "Khổ 80mm",
  width: 80,
  page: "cuon",
  perSheet: 1,
  css: `
.to{padding:3mm 4mm}.phieu{width:72mm;font-size:3.4mm;line-height:1.5;overflow-wrap:anywhere}
.shop{text-align:center;font-size:5mm;font-weight:800}.vach{height:13mm}.ma{text-align:center;letter-spacing:.2mm}
.sdt{white-space:nowrap}.phieu>.dong{margin-top:.8mm}.xem{text-align:center;font-weight:700;text-transform:uppercase;margin-top:1mm}`,
  body: `
<section class="phieu">
  <div class="shop">{{tenShop}}</div>
  ${BARCODE_ANY}
  {{#coMa}}<div class="dong">ID đơn hàng: <b>{{maDon}}</b></div>{{/coMa}}
  <div class="dong">Tổng thu: <b>{{tienThu}}</b></div>
  <div class="dong"><b>Ghi chú:</b> {{ghiChu}}</div>
  <div class="dong"><b>Người gửi:</b> {{tenShop}}{{#sdtShop}} - {{sdtShop}}{{/sdtShop}}{{#diaChiShop}} - {{diaChiShop}}{{/diaChiShop}}</div>
  <div class="dong"><b>Người nhận:</b> {{tenKhach}} - <span class="sdt">{{sdt}}</span> - {{diaChi}}</div>
  <div class="dong"><b>Hàng hóa</b> (Số lượng: {{tongSL}})</div>
  <div class="dong"><b>Khối lượng:</b> {{khoiLuong}}</div>
  <div class="dong"><b>Sản phẩm:</b>{{#sanPham}}<div>{{ten}}, SL: {{sl}}</div>{{/sanPham}}</div>
  <div class="xem">_{{xemHang}}_</div>
</section>`,
};
const NHAN: PrintKind = {
  key: "nhan",
  text: "In nhãn",
  width: 105,
  page: "105mm 60mm",
  perSheet: 1,
  css: `
.to{padding:1.5mm}.phieu{width:102mm;height:57mm;border:.4mm solid black;font-size:2.3mm;line-height:1.22;display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;overflow:hidden}
.phieu>*+*{border-top:.3mm solid black}.o{padding:.6mm 1.2mm;overflow:hidden}
.hai{display:grid;grid-template-columns:41mm 1fr;grid-template-rows:minmax(0,1fr);min-height:0;overflow:hidden}.hai>*+*{border-left:.3mm solid black}
${LOGO_CSS}.logo{font-size:4.2mm}.vach{height:7mm}.ma{display:inline;font-weight:700;margin-right:2mm}.id{display:inline}.hop{border:.25mm solid black;padding:.4mm .8mm}
.chia{font-size:5mm;font-weight:800;line-height:1.1}
.thu{font-size:3.4mm;font-weight:800}.ky{border:.25mm solid black;height:8.5mm;text-align:center}.ky b{font-size:2.7mm}`,
  body: `
<section class="phieu">
  <div class="hai"><div class="o logo">SPX Express</div><div class="o">${BARCODE}<div class="id">ID đơn hàng: <b>{{maDon}}</b></div></div></div>
  <div class="hai">
    <div class="o"><b>Từ: {{tenShop}}</b><br>{{sdtShopAn}}<br>{{diaChiShop}}</div>
    <div class="o"><b>Đến: {{tenKhach}}</b><br>{{sdtAn}}<br>{{diaChi}}</div>
  </div>
  <div class="hai">
    <div class="o"><div class="chia">{{maChia}} {{maKhuVuc}}</div>{{#maChiaTra}}Trả hàng: <b>{{maChiaTra}}</b>{{/maChiaTra}}</div>
    <div class="o">Hàng hóa (Tổng SL: {{tongSL}})<div class="hop">{{#sanPham}}<div>{{sl}} x {{ten}}</div>{{/sanPham}}</div></div>
  </div>
  <div class="hai">
    <div class="o">Tiền thu người nhận: <span class="thu">{{tienThu}}</span><br>- <b>{{xemHang}}</b>{{#ghiChu}}, {{ghiChu}}{{/ghiChu}}<br>- Chuyển hoàn sau 3 lần phát<br>- Lưu kho tối đa 5 ngày</div>
    <div class="o">Khối lượng: {{khoiLuong}}<div class="ky"><b>Chữ ký người nhận</b><br>Xác nhận hàng nguyên vẹn, không bị móp/vỡ</div></div>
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
