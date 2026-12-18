// So kiểu dáng khung dùng chung với màn mẫu đã duyệt (Task 716, chủ shop 18/12): cùng một bộ chọn, đọc computed style
// của từng phần ở cả hai trang, lệch một thuộc tính là lỗi. Hàm `collect` chạy trong trang (chuỗi mã nguồn + tham số
// JSON, như audit.ts); `diff` chạy ở Node và trong test.

export interface Target {
  key: string;
  /** Tên phần cho người đọc báo cáo. */
  label: string;
  /** Bộ chọn CSS, phần tử đầu tiên khớp. */
  sel: string;
}

/** Màn Đơn: mẫu `mau-1812.html?huong=c&mau=navy&man=don`, khung `khung-1812.html?man=don&du=mau`. */
export const DON_TARGETS: Target[] = [
  { key: "ten-man", label: "Tên màn", sel: "main h1" },
  { key: "nut-chinh", label: "Nút chính (Tạo đơn)", sel: 'main [data-slot="button"][data-variant="default"]' },
  { key: "nut-phu", label: "Nút viền (Xuất Excel)", sel: 'main [data-slot="button"][data-variant="outline"]' },
  { key: "tab", label: "Tab trạng thái", sel: 'main [role="tab"]' },
  { key: "o-tim", label: "Ô tìm", sel: 'main [data-slot="input-group"]' },
  { key: "o-tim-chu", label: "Chữ trong ô tìm", sel: 'main [data-slot="input-group"] input' },
  { key: "chon", label: "Ô chọn (Select)", sel: 'main [data-slot="select-trigger"]' },
  { key: "dau-bang", label: "Nền đầu bảng", sel: "main thead" },
  { key: "dau-cot", label: "Đầu cột", sel: "main thead th:nth-child(2)" },
  { key: "dong", label: "Dòng bảng", sel: "main tbody tr" },
  { key: "o-ma", label: "Ô mã đơn", sel: "main tbody tr td:nth-child(2)" },
  { key: "o-khach", label: "Ô khách", sel: "main tbody tr td:nth-child(3)" },
  { key: "nhan", label: "Nhãn trạng thái", sel: '[data-so="nhan"]' },
  { key: "thanh-trai", label: "Thanh trái", sel: "aside" },
  { key: "thanh-trai-muc", label: "Mục đang chọn ở thanh trái", sel: 'aside [aria-current="page"]' },
  { key: "thanh-tren", label: "Thanh trên", sel: "header" },
];

/** Màn Đơn đang mở một đơn (thêm `mo=DH2412-00871` ở cả hai trang): cột trái và đầu chi tiết. */
export const DON_MO_TARGETS: Target[] = [
  { key: "cot-trai", label: "Cột trái", sel: "main section" },
  { key: "cot-trai-ten", label: "Tên màn ở cột trái", sel: "main section h1" },
  { key: "cot-trai-tim", label: "Ô tìm ở cột trái", sel: 'main section [data-slot="input-group"]' },
  { key: "dong-mo", label: "Dòng đang mở ở cột trái", sel: 'main [data-row][aria-current="true"]' },
  { key: "dong-khac", label: "Dòng khác ở cột trái", sel: "main [data-row]:not([aria-current])" },
  { key: "dau-chi-tiet", label: "Thanh trên của chi tiết", sel: "main section + section > div" },
  { key: "ma-don", label: "Mã đơn ở chi tiết", sel: "main section + section h2" },
  {
    key: "nut-chi-tiet",
    label: "Nút chính ở chi tiết",
    sel: 'main section + section [data-slot="button"][data-variant="default"]',
  },
];

export const PROPS = [
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "height",
  "color",
  "background-color",
  "background-image",
  "border-radius",
] as const;

export type Styles = Record<string, Record<string, string> | null>;

/** Chạy trong trang: computed style của phần tử đầu tiên khớp mỗi bộ chọn (null khi không có). */
export function collect(targets: Target[], props: readonly string[]): Styles {
  const out: Styles = {};
  for (const t of targets) {
    const el = document.querySelector(t.sel);
    if (el === null) {
      out[t.key] = null;
      continue;
    }
    const st = getComputedStyle(el);
    const row: Record<string, string> = {};
    for (const p of props)
      row[p] = p === "height" ? `${String(Math.round(el.getBoundingClientRect().height))}px` : st.getPropertyValue(p);
    out[t.key] = row;
  }
  return out;
}

export interface Mismatch {
  key: string;
  label: string;
  prop: string;
  mau: string;
  khung: string;
}

/** Mọi chỗ lệch; phần thiếu ở một bên (hay ở cả hai) là lệch "có mặt". */
export function diff(targets: Target[], mau: Styles, khung: Styles): Mismatch[] {
  const out: Mismatch[] = [];
  for (const t of targets) {
    const a = mau[t.key] ?? null;
    const b = khung[t.key] ?? null;
    if (a === null || b === null) {
      // Không thấy ở mẫu là bộ chọn sai: vẫn báo, để không có ca "khớp" vì cả hai cùng trống.
      out.push({
        key: t.key,
        label: t.label,
        prop: "có mặt",
        mau: a === null ? "không có" : "có",
        khung: b === null ? "không có" : "có",
      });
      continue;
    }
    for (const p of Object.keys(a)) {
      if (a[p] !== b[p]) out.push({ key: t.key, label: t.label, prop: p, mau: a[p] ?? "", khung: b[p] ?? "" });
    }
  }
  return out;
}
