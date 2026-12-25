// Tab của danh sách khách: mỗi tab là một bộ số dựng sẵn như Nhanh (plan docs/plan/khach-hang.md việc 1). Đường link chỉ
// giữ tab, các ô số và số trang; chữ tìm (có thể là SĐT) và ID không bao giờ vào đó.
export type TabKey = "all" | "many" | "often" | "lapsed" | "deleted";

export interface Ranges {
  purchasesFrom?: number;
  purchasesTo?: number;
  cycleFrom?: number;
  cycleTo?: number;
  idleFrom?: number;
  idleTo?: number;
}

export const TAB_PRESET: Readonly<Record<TabKey, Ranges>> = {
  all: {},
  many: { purchasesFrom: 4 },
  often: { purchasesFrom: 4, cycleTo: 60 },
  lapsed: { purchasesFrom: 4, cycleTo: 60, idleFrom: 60 },
  deleted: {},
};

/** Một cặp ô "từ – đến" trên hàng lọc. */
export interface RangeField {
  label: string;
  from: keyof Ranges;
  to: keyof Ranges;
}
const BUYS: RangeField = { label: "Số lần mua", from: "purchasesFrom", to: "purchasesTo" };
const CYCLE: RangeField = { label: "Chu kỳ mua hàng", from: "cycleFrom", to: "cycleTo" };
const IDLE: RangeField = { label: "Số ngày chưa mua", from: "idleFrom", to: "idleTo" };

export const TAB_FIELDS: Readonly<Record<TabKey, readonly RangeField[]>> = {
  all: [],
  many: [BUYS],
  often: [BUYS, CYCLE],
  lapsed: [BUYS, CYCLE, IDLE],
  deleted: [],
};

/** Thứ tự như Nhanh; `locked`: chưa làm, có ổ khóa. */
export const TABS: readonly { key: TabKey | "birthday"; text: string; locked?: boolean }[] = [
  { key: "all", text: "Tất cả" },
  { key: "many", text: "Mua nhiều" },
  { key: "birthday", text: "Mua nhiều + sinh nhật trong tháng", locked: true },
  { key: "often", text: "Mua thường xuyên" },
  { key: "lapsed", text: "Lâu chưa mua" },
  { key: "deleted", text: "Đã xóa" },
];

/** Tên tham số trên đường link của từng ô số. */
const PARAM: Readonly<Record<keyof Ranges, string>> = {
  purchasesFrom: "muaTu",
  purchasesTo: "muaDen",
  cycleFrom: "ckTu",
  cycleTo: "ckDen",
  idleFrom: "nghiTu",
  idleTo: "nghiDen",
};

/** Số lớn nhất máy chủ nhận ở ô số của danh sách khách. */
const MAX_COUNT = 100_000;

/** Chữ trong ô số thành số; để trống hay không phải số nguyên thì không lọc. */
export function parseCount(text: string): number | undefined {
  return /^\d{1,6}$/u.test(text.trim()) ? Math.min(Number(text.trim()), MAX_COUNT) : undefined;
}

/** Như máy chủ (customer.ResolveSearch): chỉ chữ số thì từ 4 số, tên và mã từ 2 ký tự; ngắn hơn thì không gửi. */
export function searchable(q: string): boolean {
  const t = q.trim();
  const digits = t.replace(/[\s.+-]/gu, "");
  return /^\d+$/u.test(digits) ? digits.length >= 4 : Array.from(t).length >= 2;
}

export interface View {
  tab: TabKey;
  ranges: Ranges;
  page: number;
}

/** Chỉ ghi điều khác số dựng sẵn của tab; ô bị xóa trắng ghi rỗng để mở lại không tự điền số dựng sẵn. */
export function urlOf(s: View): URLSearchParams {
  const out = new URLSearchParams();
  if (s.tab !== "all") out.set("tab", s.tab);
  for (const f of TAB_FIELDS[s.tab]) {
    for (const k of [f.from, f.to]) {
      const v = s.ranges[k];
      if (v !== TAB_PRESET[s.tab][k]) out.set(PARAM[k], v === undefined ? "" : String(v));
    }
  }
  if (s.page > 1) out.set("trang", String(s.page));
  return out;
}

export function readUrl(sp: URLSearchParams): View {
  const found = TABS.find((t) => t.key === sp.get("tab") && t.locked !== true)?.key;
  const tab = found === undefined || found === "birthday" ? "all" : found;
  const ranges: Ranges = { ...TAB_PRESET[tab] };
  for (const f of TAB_FIELDS[tab]) {
    for (const k of [f.from, f.to]) {
      const text = sp.get(PARAM[k]);
      if (text === null) continue;
      // Rỗng hay chữ lạ: ô này không lọc.
      ranges[k] = parseCount(text);
    }
  }
  return { tab, ranges, page: parseCount(sp.get("trang") ?? "") ?? 1 };
}
