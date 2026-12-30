// Dữ liệu giả của Hóa đơn điện tử (plan docs/plan/hoa-don-dien-tu.md, việc 1 đến 9), chỉ để chủ shop xem và bấm thử màn.
// Chỉ có ở `npm run dev:gia`; trang thật vẫn hiện mục khóa. Nối API (việc 13) thì xóa tệp này.
// Nằm ở shared vì màn Đơn hàng cũng đọc (việc 9); không ghi vào index.ts vì là mã tạm.
// Dữ liệu nằm trong bộ nhớ của trang: tải lại trang là về như ban đầu. Khách, SĐT đều là giả.
import { useSyncExternalStore } from "react";

export const INVOICE_DEMO = import.meta.env.MODE === "gia";

export interface Entity {
  active: boolean;
  name: string;
  taxCode: string;
  address: string;
  place: string;
  partner: string;
  username: string;
  series: string;
}

export const APPLY_MODES = [
  { id: "draft", name: "Tự động xuất hóa đơn nháp" },
  { id: "issue", name: "Tự động phát hành hóa đơn" },
  { id: "manual", name: "Tự chọn thủ công" },
] as const;
export type ApplyMode = (typeof APPLY_MODES)[number]["id"];

export const ZERO_MODES = [
  { id: "show", name: "Hiển thị sản phẩm giá 0đ" },
  { id: "hide", name: "Không hiển thị sản phẩm" },
  { id: "full", name: "Xuất nguyên giá" },
] as const;
export const SHIP_MODES = [
  { id: "none", name: "Không xuất hóa đơn" },
  { id: "spread", name: "Tự động cộng vào giá sản phẩm" },
  { id: "line", name: 'Tự động thêm dòng sản phẩm "Phí vận chuyển"' },
] as const;
export const PAY_MODES = [
  { id: "auto", name: "Tự động theo thông tin thanh toán" },
  { id: "tm", name: "TM" },
  { id: "ck", name: "CK" },
  { id: "tmck", name: "TM / CK" },
] as const;

export const BLOCK_RULES = [
  { id: "noName", name: "Chưa khai báo tên sản phẩm xuất hóa đơn" },
  { id: "noUnit", name: "Sản phẩm chưa có đơn vị tính" },
  { id: "belowCost", name: "Sản phẩm có giá bán nhỏ hơn giá nhập" },
  { id: "negativeStock", name: "Sản phẩm có tồn âm" },
  { id: "zeroTotal", name: "Tổng tiền hóa đơn bằng 0đ" },
] as const;
export type BlockRule = (typeof BLOCK_RULES)[number]["id"];

export const KEYWORDS = ["ORDER_ID", "CUSTOMER_NAME", "CUSTOMER_MOBILE", "CUSTOMER_ADDRESS"] as const;

export interface Settings {
  orders: boolean;
  /** 2026-12-30; "" là chưa chọn. */
  startDay: string;
  apply: ApplyMode;
  block: Record<BlockRule, boolean>;
  parentName: boolean;
  parentCode: boolean;
  /** Mã các sản phẩm không tạo hóa đơn. */
  skipVariants: string[];
  zero: (typeof ZERO_MODES)[number]["id"];
  zeroSuffix: string;
  ship: (typeof SHIP_MODES)[number]["id"];
  pay: (typeof PAY_MODES)[number]["id"];
  buyerName: string;
  buyerPhone: string;
  buyerAddress: string;
}

export interface InvoiceName {
  id: string;
  name: string;
  active: boolean;
}

export interface Variant {
  id: string;
  product: string;
  /** Màu, size. */
  option: string;
  sku: string;
  category: string;
  price: number;
  unit: string;
  /** Tên xuất hóa đơn đang ghép; không có là chưa ghép. */
  nameId?: string;
}

export const TABS = [
  { key: "all", text: "Tất cả" },
  { key: "todo", text: "Cần xử lý" },
  { key: "draft", text: "Hóa đơn nháp" },
  { key: "issuing", text: "Đang phát hành" },
  { key: "issued", text: "Đã phát hành" },
  { key: "skipped", text: "Không xuất hóa đơn" },
] as const;
export type InvoiceStatus = Exclude<(typeof TABS)[number]["key"], "all">;

export const REASONS = [
  { id: "noUnit", label: "Sản phẩm chưa có đơn vị tính" },
  { id: "belowCost", label: "Sản phẩm có giá bán nhỏ hơn giá nhập" },
  { id: "negativeStock", label: "Sản phẩm có tồn âm" },
  { id: "noName", label: "Sản phẩm chưa ghép nối" },
  { id: "noTaxCode", label: "Hóa đơn gốc chưa có mã cơ quan thuế" },
  { id: "noBuyer", label: "Chưa có thông tin tên người mua" },
] as const;
export type Reason = (typeof REASONS)[number]["id"];

export const ACTIONS = [
  { id: "draft", label: "Nháp" },
  { id: "issue", label: "Phát hành" },
  { id: "adjust", label: "Điều chỉnh" },
] as const;
export type InvoiceAction = (typeof ACTIONS)[number]["id"];

export interface InvoiceLine {
  /** Mã sản phẩm (màu, size) của CRM, để dựng lại hóa đơn sau khi ghép. */
  variantId: string;
  name: string;
  unit: string;
  qty: number;
  price: number;
}

export interface Invoice {
  id: string;
  /** Mã tham chiếu gửi hãng: mã đơn, hóa đơn điều chỉnh thêm -DC1. */
  ref: string;
  orderCode: string;
  /** Giờ tạo đơn. */
  soldAt: string;
  createdAt: string;
  buyer: { name: string; phone: string; address: string; taxCode?: string };
  lines: InvoiceLine[];
  total: number;
  action: InvoiceAction;
  status: InvoiceStatus;
  reason?: Reason;
  error?: string;
  pay: string;
  number?: string;
  issuedAt?: string;
  taxAuthCode?: string;
  /** Số hóa đơn gốc của hóa đơn điều chỉnh. */
  origin?: string;
  /** Hãng giả không trả lời: nằm ở Đang phát hành tới khi bấm Cập nhật thông tin. */
  silent?: boolean;
  events: { at: string; text: string }[];
}

interface State {
  entity: Entity | null;
  settings: Settings;
  names: InvoiceName[];
  variants: Variant[];
  invoices: Invoice[];
}

const UNMATCHED = "Váy maxi hoa nhí cổ vuông";

const VARIANTS: Variant[] = [
  { id: "v1", product: "Áo sơ mi lụa cổ đức tay dài", option: "Trắng / S", sku: "ASM01-TR-S", nameId: "n1" },
  { id: "v2", product: "Áo sơ mi lụa cổ đức tay dài", option: "Trắng / M", sku: "ASM01-TR-M", nameId: "n1" },
  { id: "v3", product: "Áo sơ mi lụa cổ đức tay dài", option: "Xanh nhạt / M", sku: "ASM01-XN-M", nameId: "n1" },
  { id: "v4", product: "Chân váy xếp ly dáng dài công sở", option: "Đen / M", sku: "CV02-DE-M", nameId: "n2" },
  { id: "v5", product: "Chân váy xếp ly dáng dài công sở", option: "Be / L", sku: "CV02-BE-L", nameId: "n2" },
  { id: "v6", product: "Quần tây ống suông cạp cao", option: "Đen / 28", sku: "QT03-DE-28", nameId: "n3" },
  { id: "v7", product: UNMATCHED, option: "Hoa xanh / S", sku: "VM04-HX-S" },
  { id: "v8", product: UNMATCHED, option: "Hoa xanh / M", sku: "VM04-HX-M" },
  { id: "v9", product: "Túi vải canvas ELIMAZ", option: "Kem", sku: "TUI05-KEM", unit: "" },
].map((v, i) => ({
  category: i === 8 ? "Phụ kiện" : i < 3 ? "Áo" : i === 5 ? "Quần" : "Váy",
  price: [389_000, 389_000, 389_000, 459_000, 459_000, 520_000, 690_000, 690_000, 0][i] ?? 0,
  unit: "Chiếc",
  ...v,
}));

const line = (variantId: string, name: string, qty: number, price: number): InvoiceLine => ({
  variantId,
  name,
  unit: "Chiếc",
  qty,
  price,
});
const sum = (lines: readonly InvoiceLine[]) => lines.reduce((s, l) => s + l.qty * l.price, 0);

function invoice(
  n: number,
  status: InvoiceStatus,
  buyer: Invoice["buyer"],
  lines: InvoiceLine[],
  more: Partial<Invoice> = {},
): Invoice {
  const day = String(30 - (n % 9)).padStart(2, "0");
  const orderCode = `DH${String(1000 + n)}`;
  const soldAt = `2026-12-${day}T0${String(n % 9)}:1${String(n % 6)}:00+07:00`;
  const createdAt = `2026-12-${day}T1${String(n % 9)}:05:00+07:00`;
  const issued = status === "issued";
  return {
    id: `hd${String(n)}`,
    ref: orderCode,
    orderCode,
    soldAt,
    createdAt,
    buyer,
    lines,
    total: sum(lines),
    action: issued || status === "issuing" ? "issue" : "draft",
    status,
    pay: "TM / CK",
    ...(issued
      ? { number: String(120 + n).padStart(8, "0"), issuedAt: createdAt, taxAuthCode: `M1-26-ELMZ-${String(n)}0011` }
      : {}),
    events: [{ at: createdAt, text: "Tạo hóa đơn nháp" }],
    ...more,
  };
}

const RETAIL = { name: "Bán cho người tiêu dùng", phone: "", address: "" };
const SHIRT = "Áo sơ mi nữ";
const SKIRT = "Chân váy nữ";
const PANTS = "Quần tây nữ";

const INVOICES: Invoice[] = [
  invoice(
    12,
    "todo",
    { name: "Trần Thị Mai Anh", phone: "0987112233", address: "12 Lý Thường Kiệt, Hà Nội" },
    [line("v7", UNMATCHED, 1, 690_000), line("v1", SHIRT, 1, 389_000)],
    {
      reason: "noName",
      error: `Sản phẩm "${UNMATCHED}" chưa ghép tên xuất hóa đơn. Ghép ở tab Sản phẩm rồi bấm Tạo lại hóa đơn điện tử.`,
    },
  ),
  invoice(11, "todo", RETAIL, [line("v9", "Túi vải canvas ELIMAZ", 1, 0)], {
    reason: "noUnit",
    error:
      "Sản phẩm Túi vải canvas ELIMAZ chưa có đơn vị tính. Thêm đơn vị tính cho sản phẩm rồi bấm Tạo lại hóa đơn điện tử.",
  }),
  invoice(10, "draft", RETAIL, [line("v1", SHIRT, 2, 389_000), line("v4", SKIRT, 1, 459_000)]),
  invoice(
    9,
    "draft",
    {
      name: "Công ty TNHH Thương mại và Dịch vụ Thời trang Phương Nam Việt",
      phone: "0903445566",
      address: "Tầng 5, 88 Nguyễn Thị Minh Khai, Phường Võ Thị Sáu, Quận 3, TP. Hồ Chí Minh",
      taxCode: "0312345678",
    },
    [line("v6", PANTS, 10, 520_000), line("v2", SHIRT, 10, 389_000), line("v5", SKIRT, 5, 459_000)],
  ),
  invoice(8, "draft", RETAIL, [line("v6", PANTS, 1, 520_000)]),
  invoice(7, "issuing", RETAIL, [line("v3", SHIRT, 1, 389_000)], {
    silent: true,
    error: "Chưa rõ kết quả, bấm Cập nhật thông tin.",
  }),
  invoice(6, "issued", RETAIL, [line("v4", SKIRT, 1, 459_000), line("v2", SHIRT, 1, 389_000)]),
  invoice(5, "issued", { name: "Nguyễn Hoàng Yến", phone: "0912778899", address: "45 Trần Phú, Đà Nẵng" }, [
    line("v6", PANTS, 2, 520_000),
  ]),
  {
    ...invoice(4, "draft", RETAIL, [line("v2", SHIRT, 1, -389_000)]),
    id: "hd6dc",
    ref: "DH1006-DC1",
    orderCode: "DH1006",
    action: "adjust",
    origin: "00000126",
    events: [{ at: "2026-12-29T15:05:00+07:00", text: "Khách trả 1 món, tạo hóa đơn điều chỉnh giảm" }],
  },
  invoice(3, "skipped", RETAIL, [line("v5", SKIRT, 1, 459_000)], {
    error: "Đơn tạo trước ngày áp dụng xuất hóa đơn.",
  }),
];

let state: State = {
  entity: {
    active: true,
    name: "Hộ kinh doanh ELIMAZ",
    taxCode: "8123456789",
    address: "25 Hàng Bông, Phường Hàng Gai, Quận Hoàn Kiếm, Hà Nội",
    place: "Kho Hà Nội",
    partner: "Hãng thử",
    username: "elimaz-thu",
    series: "2C26MAA",
  },
  settings: {
    orders: true,
    startDay: "2026-12-25",
    apply: "draft",
    block: { noName: true, noUnit: true, belowCost: false, negativeStock: false, zeroTotal: true },
    parentName: false,
    parentCode: false,
    skipVariants: [],
    zero: "show",
    zeroSuffix: "Hàng khuyến mại không thu tiền",
    ship: "none",
    pay: "tmck",
    buyerName: "Bán cho người tiêu dùng",
    buyerPhone: "",
    buyerAddress: "",
  },
  names: [
    { id: "n1", name: SHIRT, active: true },
    { id: "n2", name: SKIRT, active: true },
    { id: "n3", name: PANTS, active: true },
    { id: "n4", name: "Đầm nữ", active: true },
    { id: "n5", name: "Áo khoác nữ", active: false },
  ],
  variants: VARIANTS,
  invoices: INVOICES,
};

const listeners = new Set<() => void>();
function set(next: Partial<State>) {
  state = { ...state, ...next };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** `?mau=trong` trên đường link: xem màn khi chưa có pháp nhân, chưa có hóa đơn. */
export function demoEmpty() {
  set({ entity: null, invoices: [], settings: { ...state.settings, orders: false, startDay: "" } });
}

export function useInvoiceDemo(): State {
  return useSyncExternalStore(subscribe, () => state);
}

/** Chờ như một lần gọi máy chủ. */
export const demoWait = (ms = 500) => new Promise<void>((done) => setTimeout(done, ms));

const now = () => new Date().toISOString();
const patch = (ids: readonly string[], f: (i: Invoice) => Invoice) => {
  set({ invoices: state.invoices.map((i) => (ids.includes(i.id) ? f(i) : i)) });
};

export const demo = {
  saveEntity(e: Entity) {
    set({ entity: e });
  },
  saveSettings(s: Settings) {
    set({ settings: s });
  },
  /** null: tên đã có. */
  saveName(n: { id?: string; name: string; active: boolean }): InvoiceName | null {
    const name = n.name.trim();
    if (state.names.some((x) => x.id !== n.id && x.name.toLowerCase() === name.toLowerCase())) return null;
    const saved = { id: n.id ?? `n${String(Date.now())}`, name, active: n.active };
    set({
      names: n.id === undefined ? [saved, ...state.names] : state.names.map((x) => (x.id === n.id ? saved : x)),
      // Tắt tên thì gỡ các sản phẩm đang ghép.
      variants: n.active ? state.variants : state.variants.map((v) => (v.nameId === n.id ? unmatched(v) : v)),
    });
    return saved;
  },
  match(variantId: string, nameId: string) {
    set({ variants: state.variants.map((v) => (v.id === variantId ? { ...v, nameId } : v)) });
  },
  unmatch(ids: readonly string[]) {
    set({ variants: state.variants.map((v) => (ids.includes(v.id) ? unmatched(v) : v)) });
  },
  /** Trả về số hóa đơn đã nhận và các mã bị bỏ qua. */
  issue(ids: readonly string[]): { done: number; skipped: string[] } {
    const picked = state.invoices.filter((i) => ids.includes(i.id));
    const ok = picked.filter((i) => i.status === "draft").map((i) => i.id);
    patch(ok, (i) => ({
      ...i,
      status: "issuing",
      action: i.action === "adjust" ? "adjust" : "issue",
      events: [...i.events, { at: now(), text: "Gửi hãng phát hành" }],
    }));
    setTimeout(() => {
      patch(ok, (i) => (i.status === "issuing" && i.silent !== true ? issued(i) : i));
    }, 1800);
    return { done: ok.length, skipped: picked.filter((i) => !ok.includes(i.id)).map((i) => i.ref) };
  },
  rebuild(ids: readonly string[]): { done: number; skipped: string[] } {
    const picked = state.invoices.filter((i) => ids.includes(i.id));
    const ok = picked.filter((i) => i.status === "todo" || i.status === "skipped").map((i) => i.id);
    patch(ok, rebuilt);
    return { done: ok.length, skipped: picked.filter((i) => !ok.includes(i.id)).map((i) => i.ref) };
  },
  /** Tạo nháp cho một đơn Thành công (menu đơn, việc 9). Trả về hóa đơn đã có nếu đơn đã có hóa đơn. */
  createForOrder(o: { code: string; total: number; buyer: string; createdAt: string }): Invoice {
    const had = state.invoices.find((i) => i.ref === o.code);
    if (had !== undefined) return had;
    const made: Invoice = {
      id: `hd-${o.code}`,
      ref: o.code,
      orderCode: o.code,
      soldAt: o.createdAt,
      createdAt: now(),
      buyer: { name: state.settings.buyerName === "" ? o.buyer : state.settings.buyerName, phone: "", address: "" },
      lines: [{ variantId: "v1", name: "Áo sơ mi nữ", unit: "Chiếc", qty: 1, price: o.total }],
      total: o.total,
      action: "draft",
      status: "draft",
      pay: "TM / CK",
      events: [{ at: now(), text: "Tạo hóa đơn nháp từ đơn hàng" }],
    };
    set({ invoices: [made, ...state.invoices] });
    return made;
  },
  refresh(ids: readonly string[]) {
    patch(ids, (i) => (i.status === "issuing" ? issued(i) : i));
  },
  remove(ids: readonly string[]): { done: number; skipped: string[] } {
    const picked = state.invoices.filter((i) => ids.includes(i.id));
    const ok = picked.filter((i) => i.status === "draft" || i.status === "todo").map((i) => i.id);
    set({ invoices: state.invoices.filter((i) => !ok.includes(i.id)) });
    return { done: ok.length, skipped: picked.filter((i) => !ok.includes(i.id)).map((i) => i.ref) };
  },
};

/** Bản sao bỏ các trường tùy chọn `keys`. */
export function without<T extends object>(o: T, ...keys: (keyof T)[]): T {
  const out = { ...o };
  for (const k of keys) Reflect.deleteProperty(out, k);
  return out;
}

const unmatched = (v: Variant): Variant => without(v, "nameId");

function issued(i: Invoice): Invoice {
  const rest = without(i, "error", "silent");
  const n = String(200 + state.invoices.indexOf(i)).padStart(8, "0");
  return {
    ...rest,
    status: "issued",
    number: n,
    issuedAt: now(),
    taxAuthCode: `M1-26-ELMZ-${n}`,
    events: [...i.events, { at: now(), text: `Hãng đã phát hành, số ${n}` }],
  };
}

/** Dựng lại từ đơn: còn sản phẩm chưa ghép hay thiếu đơn vị tính thì vẫn ở Cần xử lý với lỗi mới. */
function rebuilt(i: Invoice): Invoice {
  const rest = without(i, "error", "reason");
  const lines = i.lines.map((l) => {
    const v = state.variants.find((x) => x.id === l.variantId);
    const name = state.names.find((n) => n.id === v?.nameId)?.name;
    return { ...l, name: name ?? l.name, unit: v?.unit ?? l.unit };
  });
  const bad = lines.find((l) => state.variants.find((x) => x.id === l.variantId)?.nameId === undefined);
  const noUnit = lines.find((l) => l.unit === "");
  const clean = lines;
  const events = [...i.events, { at: now(), text: "Tạo lại hóa đơn" }];
  if (bad !== undefined) {
    return {
      ...rest,
      lines: clean,
      status: "todo",
      reason: "noName",
      error: `Sản phẩm "${bad.name}" chưa ghép tên xuất hóa đơn.`,
      events,
    };
  }
  if (noUnit !== undefined) {
    return {
      ...rest,
      lines: clean,
      status: "todo",
      reason: "noUnit",
      error: `Sản phẩm ${noUnit.name} chưa có đơn vị tính.`,
      events,
    };
  }
  return { ...rest, lines: clean, status: "draft", events };
}

export const STATUS_TEXT: Readonly<Record<InvoiceStatus, string>> = {
  todo: "Cần xử lý",
  draft: "Nháp",
  issuing: "Đang phát hành",
  issued: "Đã phát hành",
  skipped: "Không xuất hóa đơn",
};
