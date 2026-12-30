// Hóa đơn điện tử giả cho dev:gia (docs/plan/hoa-don-dien-tu.md; hợp đồng: openapi, PR HD-1 đến HD-5): pháp nhân, cài
// đặt, tên xuất hóa đơn, ghép sản phẩm (lấy sản phẩm của fakeSanPhamList), hóa đơn đủ năm trạng thái và một hóa đơn điều
// chỉnh. Sống trong bộ nhớ: khởi động lại dev server thì về số ban đầu. Khách, SĐT đều là giả.
// Xem ca khó:
//   ?mau=trong trên địa chỉ trang: shop chưa có pháp nhân, chưa có hóa đơn.
//   ?thu=bo-<quyền> (ví dụ bo-invoice.issue): bỏ một quyền; ?as=banhang: người không có quyền nào của module.
//   Pháp nhân: lưu mật khẩu "sai" → hãng không nhận tài khoản (auth_failed) sau vài giây; tên pháp nhân có chữ
//     "người khác" → 409 version_conflict.
//   Phát hành: vài giây sau sang Đã phát hành. Hóa đơn DH…-KTL (hãng không trả lời) nằm ở Đang phát hành tới khi bấm
//     Cập nhật thông tin. Còn hóa đơn Đang phát hành thì đổi hãng, mã số thuế của pháp nhân → 409.
//   Tạo lại DH1013 (đơn đã hoàn, không còn Thành công): có quyền invoice.draft.delete thì hóa đơn bị xóa, kết quả có
//     `deleted`; không có (?thu=bo-invoice.draft.delete) thì bỏ qua với invoice_order_not_delivered.
//   Xóa: chọn hóa đơn bán thì xóa luôn các hóa đơn điều chỉnh còn chờ của nó; chọn riêng điều chỉnh → invoice_not_draft.
//   Tải hóa đơn: người thiếu quyền xem SĐT (?thu=bo-customer.phone.read) tải hóa đơn có SĐT người mua → 403.
//   Tab Xuất hóa đơn của đơn: gửi SĐT còn dấu * → 422 phone_masked.
import type { VariantSearchHit } from "../src/api/index.ts";
import { donGia, orderFacts } from "./fakeDon.ts";
import { CATEGORIES } from "./fakeDanhMuc.ts";
import { PRODUCTS } from "./fakeSanPhamList.ts";
import { ago, errOf, ok, uuid, type Reply } from "./reply.ts";

type Obj = Record<string, unknown>;
type Answer = Reply & { raw?: string; headers?: Record<string, string> };

export const INVOICE_PERMS = [
  "invoice.settings.manage",
  "invoice.product.manage",
  "invoice.read",
  "invoice.draft.create",
  "invoice.draft.delete",
  "invoice.issue",
] as const;

const err = errOf("hoa-don");
const errField = (error: string, field: string): Reply => ({
  status: 422,
  body: { error, request_id: "gia-hoa-don", field },
});
const str = (v: unknown) => (typeof v === "string" ? v : "");
const ids = (v: unknown) => (Array.isArray(v) ? v.map(str) : []);
const now = () => new Date().toISOString();
/** Bản sao bỏ vài trường. */
function omit<T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...o };
  for (const k of keys) Reflect.deleteProperty(copy, k);
  return copy;
}
const ISSUE_MS = 5000;
const CHECK_MS = 2500;

// ---------- Pháp nhân, cài đặt ----------

interface Entity {
  id: string;
  kind: "household";
  active: boolean;
  name: string;
  taxCode: string;
  address: string;
  place: string;
  provider: string;
  username: string;
  series: string;
  status: "draft" | "checking" | "active" | "auth_failed";
  hasCredentials: boolean;
  lastCheckAt?: string;
  version: number;
}
let entity: Entity | null = {
  id: uuid(0x90, 1),
  kind: "household",
  active: true,
  name: "Hộ kinh doanh ELIMAZ",
  taxCode: "8123456789",
  address: "25 Hàng Bông, Phường Hàng Gai, Quận Hoàn Kiếm, Hà Nội",
  place: "Kho Hà Nội",
  provider: "fake",
  username: "elimaz-thu",
  series: "2C26MAA",
  status: "active",
  hasCredentials: true,
  lastCheckAt: ago(30),
  version: 1,
};
let password = "dung";
/** Lần kiểm kết nối đang chạy nền: tới giờ thì có kết quả. */
let checkDue = 0;

let settings = {
  orders: true,
  startDay: "2026-12-01",
  apply: "draft",
  block: { noName: true, noUnit: true, belowCost: false, negativeStock: false, zeroTotal: true },
  parentName: false,
  parentCode: false,
  skipVariantIds: [] as string[],
  zero: "show",
  zeroSuffix: "Hàng khuyến mại không thu tiền",
  ship: "none",
  pay: "tmck",
  buyerName: "Bán cho người tiêu dùng",
  buyerPhone: "",
  buyerAddress: "",
  version: 1,
};

// ---------- Tên xuất hóa đơn, ghép ----------

interface Name {
  id: string;
  name: string;
  active: boolean;
  version: number;
}
const NAMES: Name[] = ["Áo sơ mi nữ", "Chân váy nữ", "Quần tây nữ", "Đầm nữ", "Áo khoác nữ"].map((name, i) => ({
  id: uuid(0x92, i + 1),
  name,
  active: i !== 4,
  version: 1,
}));
/** variantId → nameId. Mẫu thứ 4, 8, 12… để chưa ghép. */
const MATCH = new Map<string, string>();
PRODUCTS.forEach((p, n) => {
  const name = n % 4 === 3 ? undefined : NAMES[n % 3];
  if (name !== undefined) for (const v of p.variants) MATCH.set(v.id, name.id);
});
const foldName = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/gu, "d").toLowerCase();
const matchedCount = (id: string) => [...MATCH.values()].filter((x) => x === id).length;
const nameOut = (n: Name) => ({ ...n, matchedCount: matchedCount(n.id) });

const variants = () =>
  PRODUCTS.flatMap((p) =>
    p.variants.map((v) => {
      const nameId = MATCH.get(v.id);
      const name = NAMES.find((n) => n.id === nameId);
      return {
        variantId: v.id,
        productId: p.id,
        productCode: p.code,
        productName: p.name,
        color: v.color,
        size: v.size,
        sku: v.sku,
        price: v.price,
        unit: p.unit ?? "Chiếc",
        categoryId: p.categoryId,
        categoryName: CATEGORIES.find((c) => c.id === p.categoryId)?.name ?? "",
        ...(name === undefined ? {} : { invoiceNameId: name.id, invoiceName: name.name }),
      };
    }),
  );

function page<T>(rows: readonly T[], url: URL, idOf: (r: T) => string) {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? "50") || 50, 1), 200);
  const cursor = url.searchParams.get("cursor");
  const from = cursor === null ? 0 : rows.findIndex((r) => idOf(r) === cursor) + 1;
  const items = rows.slice(from, from + limit);
  const last = items.at(-1);
  return { items, ...(from + limit < rows.length && last !== undefined ? { nextCursor: idOf(last) } : {}) };
}

// ---------- Hóa đơn ----------

interface Line {
  lineNo: number;
  kind: "item";
  variantId: string;
  code: string;
  name: string;
  unit: string;
  qty: number;
  unitPrice: number;
  amount: number;
}
interface Invoice {
  id: string;
  ref: string;
  orderId: string;
  orderCode: string;
  channel: string;
  kind: "sale" | "adjust";
  status: "todo" | "draft" | "issuing" | "issued" | "skipped";
  action: "draft" | "issue" | "adjust";
  reason?: string;
  error?: string;
  buyer: { name: string; phone: string; address: string; taxCode: string };
  lines: Line[];
  total: number;
  pay: string;
  soldAt: string;
  createdAt: string;
  number?: string;
  issuedAt?: string;
  taxAuthCode?: string;
  origin?: { ref: string; number: string };
  events: { at: string; kind: string; byName?: string }[];
  version: number;
  /** Hãng giả không trả lời: ở Đang phát hành tới khi bấm Cập nhật thông tin. */
  silent?: boolean;
  /** Lúc hãng giả sẽ trả kết quả phát hành. */
  due?: number;
  /** Đơn của hóa đơn không còn ở Thành công (đã hoàn). */
  orderGone?: boolean;
}

const variantAt = (n: number) => {
  const p = PRODUCTS[n];
  const v = p?.variants[0];
  if (p === undefined || v === undefined) throw new Error("fakeHoaDon: thiếu sản phẩm giả");
  return { p, v };
};
function line(lineNo: number, n: number, qty: number, sign = 1): Line {
  const { p, v } = variantAt(n);
  const name = NAMES.find((x) => x.id === MATCH.get(v.id))?.name ?? p.name;
  return {
    lineNo,
    kind: "item",
    variantId: v.id,
    code: v.sku,
    name,
    unit: p.unit ?? "Chiếc",
    qty,
    unitPrice: sign * v.price,
    amount: sign * v.price * qty,
  };
}
const RETAIL = { name: "Bán cho người tiêu dùng", phone: "", address: "", taxCode: "" };
let numberSeq = 126;
const nextNumber = () => String(++numberSeq).padStart(8, "0");

function seed(
  n: number,
  status: Invoice["status"],
  buyer: Invoice["buyer"],
  lines: Line[],
  more: Partial<Invoice> = {},
): Invoice {
  const code = `DH${String(1000 + n)}`;
  const createdAt = ago(n * 7 + 2);
  const issued = status === "issued";
  return {
    id: uuid(0x91, n),
    ref: code,
    orderId: uuid(0x94, n),
    orderCode: code,
    channel: "manual",
    kind: "sale",
    status,
    action: issued || status === "issuing" ? "issue" : "draft",
    buyer,
    lines,
    total: lines.reduce((s, l) => s + l.amount, 0),
    pay: "TM / CK",
    soldAt: ago(n * 7 + 30),
    createdAt,
    ...(issued
      ? { number: String(120 + n).padStart(8, "0"), issuedAt: createdAt, taxAuthCode: `M1-26-ELMZ-${String(n)}0011` }
      : {}),
    events: [
      { at: createdAt, kind: "created" },
      ...(issued || status === "issuing" ? [{ at: createdAt, kind: "issue_requested", byName: "Chủ shop" }] : []),
      ...(issued ? [{ at: createdAt, kind: "issued" }] : []),
    ],
    version: 1,
    ...more,
  };
}

const UNMATCHED = variantAt(3).p.name;
let INVOICES: Invoice[] = [
  seed(13, "todo", { ...RETAIL, name: "" }, [line(1, 2, 1)], {
    orderGone: true,
    reason: "noBuyer",
    error: "Chưa có tên người mua. Điền ở tab Xuất hóa đơn của đơn hoặc ở Cài đặt rồi bấm Tạo lại hóa đơn điện tử.",
  }),
  seed(
    12,
    "todo",
    { name: "Trần Thị Mai Anh", phone: "0987112233", address: "12 Lý Thường Kiệt, Hà Nội", taxCode: "" },
    [line(1, 3, 1), line(2, 0, 1)],
    {
      reason: "noName",
      error: `Sản phẩm "${UNMATCHED}" chưa ghép tên xuất hóa đơn. Ghép ở tab Sản phẩm rồi bấm Tạo lại hóa đơn điện tử.`,
    },
  ),
  seed(11, "todo", { ...RETAIL, name: "" }, [line(1, 1, 1)], {
    reason: "noBuyer",
    error: "Chưa có tên người mua. Điền ở tab Xuất hóa đơn của đơn hoặc ở Cài đặt rồi bấm Tạo lại hóa đơn điện tử.",
  }),
  seed(10, "draft", RETAIL, [line(1, 0, 2), line(2, 1, 1)]),
  seed(
    9,
    "draft",
    {
      name: "Công ty TNHH Thương mại và Dịch vụ Thời trang Phương Nam Việt",
      phone: "0903445566",
      address: "Tầng 5, 88 Nguyễn Thị Minh Khai, Phường Võ Thị Sáu, Quận 3, TP. Hồ Chí Minh",
      taxCode: "0312345678",
    },
    [line(1, 2, 10), line(2, 0, 10), line(3, 1, 5), line(4, 4, 2)],
  ),
  seed(8, "draft", RETAIL, [line(1, 2, 1)]),
  seed(7, "issuing", RETAIL, [line(1, 0, 1)], {
    ref: "DH1007-KTL",
    silent: true,
    error: "Chưa rõ kết quả, bấm Cập nhật thông tin.",
    events: [
      { at: ago(51), kind: "created" },
      { at: ago(50), kind: "issue_requested", byName: "Chủ shop" },
      { at: ago(50), kind: "issue_unknown" },
    ],
  }),
  seed(6, "issued", RETAIL, [line(1, 1, 1), line(2, 0, 1)]),
  seed(5, "issued", { name: "Nguyễn Hoàng Yến", phone: "0912778899", address: "45 Trần Phú, Đà Nẵng", taxCode: "" }, [
    line(1, 2, 2),
  ]),
  {
    ...seed(4, "draft", RETAIL, [line(2, 0, 1, -1)]),
    id: uuid(0x91, 60),
    ref: "DH1006-DC1",
    orderId: uuid(0x94, 6),
    orderCode: "DH1006",
    kind: "adjust",
    action: "adjust",
    origin: { ref: "DH1006", number: "00000126" },
  },
  // Điều chỉnh còn chờ của hóa đơn bán nháp DH1008: xóa DH1008 thì đi theo, cả hai tính vào done.
  {
    ...seed(2, "draft", RETAIL, [line(1, 2, 1, -1)]),
    id: uuid(0x91, 80),
    ref: "DH1008-DC1",
    orderId: uuid(0x94, 8),
    orderCode: "DH1008",
    kind: "adjust",
    action: "adjust",
  },
  seed(3, "skipped", RETAIL, [line(1, 1, 1)], { error: "Mọi sản phẩm của đơn nằm trong danh sách không tạo hóa đơn." }),
];

/** Dựng lại từ đơn: còn sản phẩm chưa ghép hay thiếu đơn vị tính thì ở Cần xử lý với lý do mới. */
function rebuilt(i: Invoice): Invoice {
  const rest = omit(i, "reason", "error");
  const all = variants();
  const lines = i.lines.map((l) => {
    const v = all.find((x) => x.variantId === l.variantId);
    return { ...l, name: v?.invoiceName ?? v?.productName ?? l.name, unit: v?.unit ?? l.unit };
  });
  const base = {
    ...rest,
    lines,
    version: i.version + 1,
    events: [...i.events, { at: now(), kind: "rebuilt", byName: "Chủ shop" }],
  };
  const noName = lines.find((l) => all.find((x) => x.variantId === l.variantId)?.invoiceNameId === undefined);
  if (settings.block.noName && noName !== undefined) {
    return {
      ...base,
      status: "todo",
      reason: "noName",
      error: `Sản phẩm "${noName.name}" chưa ghép tên xuất hóa đơn.`,
    };
  }
  const noUnit = lines.find((l) => l.unit === "");
  if (settings.block.noUnit && noUnit !== undefined) {
    return { ...base, status: "todo", reason: "noUnit", error: `Sản phẩm ${noUnit.name} chưa có đơn vị tính.` };
  }
  if (base.buyer.name === "") {
    const name = settings.buyerName.replace("ORDER_ID", i.orderCode);
    if (name === "") return { ...base, status: "todo", reason: "noBuyer", error: "Chưa có tên người mua." };
    return { ...base, buyer: { ...base.buyer, name }, status: "draft" };
  }
  return { ...base, status: "draft" };
}

function issued(i: Invoice): Invoice {
  const rest = omit(i, "error", "silent", "due");
  const number = nextNumber();
  return {
    ...rest,
    status: "issued",
    number,
    issuedAt: now(),
    taxAuthCode: `M1-26-ELMZ-${number}`,
    version: i.version + 1,
    events: [...i.events, { at: now(), kind: "issued" }],
  };
}

/** Việc nền của hãng giả: tới giờ thì có kết quả kiểm kết nối, kết quả phát hành. */
function tick() {
  const t = Date.now();
  if (entity !== null && checkDue !== 0 && t >= checkDue) {
    checkDue = 0;
    const failed = password === "sai";
    entity = { ...entity, status: failed ? "auth_failed" : "active", lastCheckAt: now() };
  }
  INVOICES = INVOICES.map((i) => (i.status === "issuing" && i.due !== undefined && t >= i.due ? issued(i) : i));
}

/** Một lệnh nhiều dòng: làm với các dòng `allowed` cho, còn lại vào skipped kèm mã. */
function bulk(body: Obj, check: (i: Invoice) => string | undefined, apply: (i: Invoice) => Invoice | null): Reply {
  const skipped: { ref: string; code: string }[] = [];
  let done = 0;
  for (const id of ids(body.ids)) {
    const i = INVOICES.find((x) => x.id === id);
    const code = i === undefined ? "not_found" : check(i);
    if (i === undefined || code !== undefined) {
      skipped.push({ ref: i?.ref ?? "", code: code ?? "not_found" });
      continue;
    }
    const next = apply(i);
    INVOICES = next === null ? INVOICES.filter((x) => x.id !== id) : INVOICES.map((x) => (x.id === id ? next : x));
    done += 1;
  }
  return ok({ done, skipped });
}

/** Hóa đơn điều chỉnh còn chờ (nháp, cần xử lý) của một hóa đơn bán. */
const pendingAdjusts = (sale: Invoice) =>
  INVOICES.filter((a) => a.kind === "adjust" && a.orderId === sale.orderId && locked(a) === undefined);
const orderDelivered = (i: Invoice) =>
  i.orderGone !== true && (orderFacts(i.orderId)?.status ?? "delivered") === "delivered";

/** Xóa: hóa đơn bán nháp, cần xử lý đi cùng các điều chỉnh còn chờ của nó (có trong lô thì tính vào done); điều chỉnh chọn riêng bị bỏ qua. */
function deleteMany(picked: string[]): Reply {
  const skipped: { ref: string; code: string }[] = [];
  const gone = new Set<string>();
  for (const id of picked) {
    const i = INVOICES.find((x) => x.id === id);
    if (i === undefined) skipped.push({ ref: "", code: "not_found" });
    else if (i.kind === "adjust") {
      const sale = INVOICES.find((x) => x.kind === "sale" && x.orderId === i.orderId);
      const withSale =
        sale !== undefined && picked.includes(sale.id) && locked(sale) === undefined && sale.status !== "skipped";
      if (!withSale || locked(i) !== undefined) skipped.push({ ref: i.ref, code: locked(i) ?? "invoice_not_draft" });
    } else if (locked(i) !== undefined || i.status === "skipped") {
      skipped.push({ ref: i.ref, code: locked(i) ?? "invoice_not_draft" });
    } else {
      gone.add(i.id);
      for (const a of pendingAdjusts(i)) gone.add(a.id);
    }
  }
  INVOICES = INVOICES.filter((i) => !gone.has(i.id));
  // Điều chỉnh đi theo hóa đơn bán mà không nằm trong lô thì vẫn bị xóa nhưng không tính vào done.
  const adjustsOutside = [...gone].filter((id) => !picked.includes(id)).length;
  return ok({ done: gone.size - adjustsOutside, skipped });
}

/** Tạo lại: đơn không còn Thành công thì xóa hóa đơn (tính vào done và deleted) khi người gọi có quyền xóa nháp. */
function rebuildMany(picked: string[], canDelete: boolean): Reply {
  const skipped: { ref: string; code: string }[] = [];
  let done = 0;
  let deleted = 0;
  for (const id of picked) {
    const i = INVOICES.find((x) => x.id === id);
    const code =
      i === undefined
        ? "not_found"
        : (locked(i) ??
          (i.kind === "adjust" && INVOICES.find((o) => o.ref === i.origin?.ref)?.status !== "issued"
            ? "invoice_blocked"
            : i.kind === "sale" && !orderDelivered(i) && (!canDelete || i.status === "skipped")
              ? "invoice_order_not_delivered"
              : undefined));
    if (i === undefined || code !== undefined) {
      skipped.push({ ref: i?.ref ?? "", code: code ?? "not_found" });
    } else if (i.kind === "sale" && !orderDelivered(i)) {
      const gone = new Set([i.id, ...pendingAdjusts(i).map((a) => a.id)]);
      INVOICES = INVOICES.filter((x) => !gone.has(x.id));
      done += 1;
      deleted += 1;
    } else {
      // Hóa đơn bán dựng lại theo phần khách còn giữ nên các điều chỉnh còn chờ của nó bị xóa.
      const gone = new Set(i.kind === "sale" ? pendingAdjusts(i).map((a) => a.id) : []);
      INVOICES = INVOICES.filter((x) => !gone.has(x.id)).map((x) => (x.id === id ? rebuilt(i) : x));
      done += 1;
    }
  }
  return ok({ done, skipped, ...(deleted > 0 ? { deleted } : {}) });
}

const locked = (i: Invoice) => (i.status === "issuing" || i.status === "issued" ? "invoice_issued_locked" : undefined);

const invoiceOut = (i: Invoice, seesPhone: boolean, withEvents: boolean) => {
  const { events, buyer, ...rest } = omit(i, "silent", "due", "orderGone");
  const phone = seesPhone || buyer.phone === "" ? buyer.phone : `******${buyer.phone.slice(-4)}`;
  return { ...rest, buyer: { ...buyer, phone }, ...(withEvents ? { events } : {}) };
};

function listInvoices(url: URL, seesPhone: boolean): Reply {
  const q = url.searchParams;
  const tab = q.get("tab") ?? "all";
  const between = (at: string | undefined, from: string | null, to: string | null) =>
    (from === null && to === null) || (at !== undefined && (from === null || at >= from) && (to === null || at < to));
  const rows = INVOICES.filter(
    (i) =>
      (tab === "all" || i.status === tab) &&
      i.ref.toLowerCase().startsWith((q.get("ref") ?? "").toLowerCase()) &&
      (q.get("number") === null || (i.number ?? "").startsWith(q.get("number") ?? "")) &&
      (q.get("reason") === null || i.reason === q.get("reason")) &&
      (q.get("action") === null || i.action === q.get("action")) &&
      between(i.soldAt, q.get("soldFrom"), q.get("soldTo")) &&
      between(i.createdAt, q.get("createdFrom"), q.get("createdTo")) &&
      between(i.issuedAt, q.get("issuedFrom"), q.get("issuedTo")),
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const p = page(rows, url, (i) => i.id);
  return ok({ ...p, items: p.items.map((i) => invoiceOut(i, seesPhone, false)) });
}

function createFromOrder(orderId: string): Reply {
  const had = INVOICES.find((i) => i.orderId === orderId && i.kind === "sale");
  if (had !== undefined) return ok(invoiceOut(had, true, true));
  const o = orderFacts(orderId);
  if (o === undefined) return err(404, "not_found");
  if (entity === null) return err(404, "invoice_entity_missing");
  if (!entity.active || entity.status !== "active") return err(409, "invoice_entity_inactive");
  if (o.status !== "delivered") return err(409, "invoice_order_not_delivered");
  if (settings.startDay === "" || o.createdAt.slice(0, 10) < settings.startDay) {
    return err(409, "invoice_order_before_start");
  }
  const lines = o.lines.map((l, n) => ({
    lineNo: n + 1,
    kind: "item" as const,
    variantId: variantAt(n % 3).v.id,
    code: l.sku,
    name: NAMES[n % 3]?.name ?? l.name,
    unit: "Chiếc",
    qty: l.qty,
    unitPrice: Math.floor(l.eligible / Math.max(l.qty, 1)),
    amount: l.eligible,
  }));
  const made: Invoice = {
    id: uuid(0x91, 1000 + INVOICES.length),
    ref: o.code,
    orderId,
    orderCode: o.code,
    channel: o.channel,
    kind: "sale",
    status: "draft",
    action: "draft",
    buyer: BUYERS.get(orderId)?.wantsInvoice === true ? orderBuyer(orderId) : { ...RETAIL, name: settings.buyerName },
    lines,
    total: lines.reduce((s, l) => s + l.amount, 0),
    pay: "TM / CK",
    soldAt: o.createdAt,
    createdAt: now(),
    events: [{ at: now(), kind: "created", byName: "Chủ shop" }],
    version: 1,
  };
  INVOICES = [made, ...INVOICES];
  return ok(made, 201);
}

// ---------- Thông tin xuất hóa đơn của đơn ----------

const NO_BUYER = {
  wantsInvoice: false,
  kind: "company",
  name: "",
  taxCode: "",
  address: "",
  receiver: "",
  phone: "",
  email: "",
};
const BUYERS = new Map<string, typeof NO_BUYER>();
const orderBuyer = (orderId: string) => {
  const b = BUYERS.get(orderId) ?? NO_BUYER;
  return { name: b.name, phone: b.phone, address: b.address, taxCode: b.taxCode };
};

function putBuyer(orderId: string, body: Obj): Reply {
  const b = { ...NO_BUYER, ...body };
  if (str(b.phone).includes("*")) return err(422, "phone_masked");
  if (b.wantsInvoice && str(b.name).trim() === "") return errField("setting_out_of_range", "name");
  const tax = str(b.taxCode);
  if (b.wantsInvoice && !(tax === "" ? b.kind === "person" : /^(\d{10}|\d{13})$/u.test(tax))) {
    return err(422, "invoice_tax_code_invalid");
  }
  const mine = INVOICES.filter((i) => i.orderId === orderId && i.kind === "sale");
  if (mine.some((i) => locked(i) !== undefined)) return err(409, "invoice_issued_locked");
  BUYERS.set(orderId, b);
  INVOICES = INVOICES.map((i) =>
    mine.includes(i)
      ? rebuilt({ ...i, buyer: b.wantsInvoice ? orderBuyer(orderId) : { ...RETAIL, name: settings.buyerName } })
      : i,
  );
  return ok(b);
}

// ---------- Từng nhóm đường ----------

function entityApi(method: string, path: string, body: Obj): Reply {
  if (path === "/providers") return ok({ items: [{ key: "fake", name: "Hãng thử" }] });
  if (path === "/entity/check" && method === "POST") {
    if (entity === null) return err(404, "invoice_entity_missing");
    checkDue = Date.now() + CHECK_MS;
    return ok(entity, 202);
  }
  if (method === "GET") return entity === null ? err(404, "invoice_entity_missing") : ok(entity);
  if (method !== "PUT") return err(404, "not_found");
  const version = Number(body.version ?? 0);
  if (version !== (entity?.version ?? 0) || str(body.name).includes("người khác")) return err(409, "version_conflict");
  if (!/^(\d{10}|\d{13})$/u.test(str(body.taxCode))) return err(422, "invoice_tax_code_invalid");
  if (!/^[A-Z0-9]{6,8}$/u.test(str(body.series))) return err(422, "invoice_series_invalid");
  if (str(body.provider) !== "fake") return err(422, "invoice_provider_unknown");
  for (const f of ["name", "address", "username"]) {
    if (str(body[f]).trim() === "") return errField("setting_out_of_range", f);
  }
  const pass = str(body.password);
  if (entity === null && pass === "") return errField("setting_out_of_range", "password");
  if (
    entity !== null &&
    INVOICES.some((i) => i.status === "issuing") &&
    (entity.provider !== str(body.provider) || entity.taxCode !== str(body.taxCode))
  ) {
    return err(409, "invoice_issuing_in_progress");
  }
  const recheck = entity === null || pass !== "" || entity.username !== str(body.username);
  if (pass !== "") password = pass;
  const { lastCheckAt } = entity ?? {};
  entity = {
    id: entity?.id ?? uuid(0x90, 1),
    kind: "household",
    active: body.active === true,
    name: str(body.name),
    taxCode: str(body.taxCode),
    address: str(body.address),
    place: str(body.place),
    provider: "fake",
    username: str(body.username),
    series: str(body.series),
    status: recheck ? "checking" : (entity?.status ?? "checking"),
    hasCredentials: true,
    ...(lastCheckAt === undefined ? {} : { lastCheckAt }),
    version: version + 1,
  };
  if (recheck) checkDue = Date.now() + CHECK_MS;
  return ok(entity);
}

/** Như máy chủ: trả kèm tên các sản phẩm "không tạo hóa đơn" theo thứ tự mã; mã không còn trong danh mục thì bỏ qua. */
function settingsOut() {
  const url = new URL("http://gia/api/v1/catalog/variants/search?q=&limit=100000");
  const all = (donGia("GET", url, {})?.body ?? []) as VariantSearchHit[];
  const skipVariants = settings.skipVariantIds.flatMap((id) => {
    const v = all.find((x) => x.variantId === id);
    return v === undefined ? [] : [{ variantId: id, productName: v.productName, color: v.color, size: v.size }];
  });
  return { ...settings, skipVariants };
}

function settingsApi(method: string, body: Obj): Reply {
  if (method === "GET") return ok(settingsOut());
  if (Number(body.version) !== settings.version) return err(409, "version_conflict");
  for (const f of ["buyerName", "buyerAddress"]) {
    if (str(body[f]).includes("CUSTOMER_MOBILE")) return errField("setting_out_of_range", f);
  }
  if (ids(body.skipVariantIds).length > 200) return errField("setting_out_of_range", "skipVariantIds");
  settings = { ...settings, ...body, skipVariantIds: ids(body.skipVariantIds), version: settings.version + 1 };
  return ok(settingsOut());
}

function productsApi(method: string, path: string, url: URL, body: Obj): Reply {
  const q = url.searchParams;
  if (path === "/names" && method === "GET") {
    const text = foldName(q.get("q") ?? "");
    const matched = q.get("matched");
    const active = q.get("active");
    const rows = NAMES.filter(
      (n) =>
        foldName(n.name).includes(text) &&
        (active === null || String(n.active) === active) &&
        (matched === null || String(matchedCount(n.id) > 0) === matched),
    );
    const p = page(rows, url, (n) => n.id);
    return ok({ ...p, items: p.items.map(nameOut) });
  }
  if (path === "/names" && method === "POST") {
    const name = str(body.name).trim();
    if (name === "" || name.length > 200) return errField("setting_out_of_range", "name");
    if (NAMES.some((n) => foldName(n.name) === foldName(name))) return err(409, "invoice_name_taken");
    const made = { id: uuid(0x92, NAMES.length + 1), name, active: body.active !== false, version: 1 };
    NAMES.unshift(made);
    return ok(nameOut(made), 201);
  }
  const nameId = /^\/names\/([^/]+)$/u.exec(path)?.[1];
  if (nameId !== undefined && method === "PATCH") {
    const n = NAMES.find((x) => x.id === nameId);
    if (n === undefined) return err(404, "not_found");
    if (Number(body.version) !== n.version) return err(409, "version_conflict");
    if (typeof body.name === "string") {
      const name = body.name.trim();
      if (name === "") return errField("setting_out_of_range", "name");
      if (NAMES.some((x) => x.id !== n.id && foldName(x.name) === foldName(name))) {
        return err(409, "invoice_name_taken");
      }
      n.name = name;
    }
    let unmatched = 0;
    if (typeof body.active === "boolean") {
      n.active = body.active;
      if (!n.active) {
        for (const [v, id] of MATCH) {
          if (id !== n.id) continue;
          MATCH.delete(v);
          unmatched += 1;
        }
      }
    }
    n.version += 1;
    return ok({ name: nameOut(n), unmatched });
  }
  if (path === "/variants/counts") {
    const all = variants();
    return ok({ all: all.length, unmatched: all.filter((v) => v.invoiceNameId === undefined).length });
  }
  if (path === "/variants" && method === "GET") {
    const text = fold(q.get("q") ?? "");
    const rows = variants().filter(
      (v) =>
        (q.get("tab") !== "unmatched" || v.invoiceNameId === undefined) &&
        (fold(v.productName).includes(text) || fold(v.sku).startsWith(text) || fold(v.productCode).startsWith(text)) &&
        (q.get("categoryId") === null || v.categoryId === q.get("categoryId")) &&
        (q.get("nameId") === null || v.invoiceNameId === q.get("nameId")),
    );
    const p = page(rows, url, (v) => v.variantId);
    return ok({ ...p, items: p.items.map((v) => omit(v, "categoryId")) });
  }
  if (path === "/variants/unmatch" && method === "POST") {
    let unmatched = 0;
    for (const id of ids(body.variantIds)) if (MATCH.delete(id)) unmatched += 1;
    return ok({ unmatched });
  }
  const variantId = /^\/variants\/([^/]+)\/name$/u.exec(path)?.[1];
  if (variantId !== undefined && method === "PUT") {
    const n = NAMES.find((x) => x.id === str(body.nameId));
    if (n === undefined || !variants().some((v) => v.variantId === variantId)) return err(404, "not_found");
    if (!n.active) return err(409, "invoice_name_inactive");
    MATCH.set(variantId, n.id);
    return ok({ variantId, nameId: n.id });
  }
  return err(404, "not_found");
}

function invoicesApi(method: string, path: string, url: URL, body: Obj, can: (p: string) => boolean): Answer {
  const seesPhone = can("customer.phone.read");
  const need = (p: string, run: () => Answer) => (can(p) ? run() : err(403, "forbidden"));
  if (path === "/invoices" && method === "GET") return need("invoice.read", () => listInvoices(url, seesPhone));
  if (path === "/invoices" && method === "POST") {
    return need("invoice.draft.create", () => createFromOrder(str(body.orderId)));
  }
  if (path === "/invoices/counts") {
    return need("invoice.read", () => {
      const n = (s: string) => INVOICES.filter((i) => i.status === s).length;
      return ok({
        all: INVOICES.length,
        todo: n("todo"),
        draft: n("draft"),
        issuing: n("issuing"),
        issued: n("issued"),
        skipped: n("skipped"),
      });
    });
  }
  if (path === "/invoices/rebuild") {
    return need("invoice.draft.create", () => rebuildMany(ids(body.ids), can("invoice.draft.delete")));
  }
  if (path === "/invoices/delete") {
    return need("invoice.draft.delete", () => deleteMany(ids(body.ids)));
  }
  if (path === "/invoices/issue") {
    return need("invoice.issue", () => {
      if (entity === null) return err(404, "invoice_entity_missing");
      if (!entity.active || entity.status !== "active") return err(409, "invoice_entity_inactive");
      const r = bulk(
        body,
        (i) => locked(i) ?? (i.status === "draft" ? undefined : "invoice_blocked"),
        (i) => ({
          ...i,
          status: "issuing",
          action: i.kind === "adjust" ? "adjust" : "issue",
          due: Date.now() + ISSUE_MS,
          version: i.version + 1,
          events: [...i.events, { at: now(), kind: "issue_requested", byName: "Chủ shop" }],
        }),
      );
      return { ...r, status: 202 };
    });
  }
  if (path === "/invoices/refresh") {
    return need("invoice.issue", () => {
      if (entity === null) return err(404, "invoice_entity_missing");
      const r = bulk(
        body,
        (i) => (i.status === "todo" || i.status === "skipped" ? "invoice_not_issued" : undefined),
        // Hãng giả đã có chứng từ của hóa đơn "không trả lời": lần hỏi lại vài giây sau là ra số.
        (i) => (i.status === "issuing" ? { ...i, due: Date.now() + 3000 } : i),
      );
      return { ...r, status: 202 };
    });
  }
  const file = /^\/invoices\/([^/]+)\/file$/u.exec(path)?.[1];
  const one = INVOICES.find((i) => i.id === (file ?? /^\/invoices\/([^/]+)$/u.exec(path)?.[1]));
  if (method !== "GET") return err(404, "not_found");
  return need("invoice.read", () => {
    if (one === undefined) return err(404, "not_found");
    if (file === undefined) return ok(invoiceOut(one, seesPhone, true));
    if (one.status !== "issued") return err(409, "invoice_not_issued");
    if (!seesPhone && one.buyer.phone !== "") return err(403, "forbidden");
    return {
      status: 200,
      body: null,
      raw: `%PDF-1.4\n% Hóa đơn giả ${one.number ?? ""} của dev:gia\n%%EOF\n`,
      headers: { "content-type": "application/pdf" },
    };
  });
}

const done = new Map<string, Answer>();

/** Trả lời riêng của Hóa đơn điện tử; undefined: đường không thuộc module, để bộ giả khác trả lời. */
export function hoaDonGia(
  method: string,
  url: URL,
  body: Obj,
  key: string | undefined,
  perms: readonly string[],
  referer: string | undefined,
): Answer | undefined {
  const order = /^\/api\/v1\/orders\/([^/]+)\/(invoice-buyer|invoices)$/u.exec(url.pathname);
  const path = /^\/api\/v1\/invoice(\/.*)$/u.exec(url.pathname)?.[1];
  if (order === null && path === undefined) return undefined;
  const page = new URL(referer ?? "/", "http://gia").searchParams;
  const off = page.get("thu")?.split(",") ?? [];
  const can = (p: string) => perms.includes(p) && !off.includes(`bo-${p}`);
  tick();
  const seen = key === undefined ? undefined : done.get(key);
  if (seen !== undefined) return seen;
  const reply = ((): Answer => {
    if (order !== null) {
      const [, orderId = "", what] = order;
      if (what === "invoices") {
        if (!can("invoice.read")) return err(403, "forbidden");
        const items = INVOICES.filter((i) => i.orderId === orderId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(({ id, ref, kind, status, action, reason, error, total, number, issuedAt, createdAt }) => ({
            id,
            ref,
            kind,
            status,
            action,
            ...(reason === undefined ? {} : { reason }),
            ...(error === undefined ? {} : { error }),
            total,
            ...(number === undefined ? {} : { number }),
            ...(issuedAt === undefined ? {} : { issuedAt }),
            createdAt,
          }));
        return ok({ items });
      }
      if (!can("invoice.draft.create")) return err(403, "forbidden");
      return method === "GET" ? ok(BUYERS.get(orderId) ?? NO_BUYER) : putBuyer(orderId, body);
    }
    const p = path ?? "";
    if (/^\/(entity|providers|settings)/u.test(p)) {
      if (!can("invoice.settings.manage")) return err(403, "forbidden");
      if (p === "/settings") return settingsApi(method, body);
      if (page.get("mau") === "trong" && method === "GET" && p === "/entity") {
        return err(404, "invoice_entity_missing");
      }
      return entityApi(method, p, body);
    }
    if (/^\/(names|variants)/u.test(p)) {
      return can("invoice.product.manage") ? productsApi(method, p, url, body) : err(403, "forbidden");
    }
    if (page.get("mau") === "trong" && method === "GET" && can("invoice.read")) {
      if (p === "/invoices") return ok({ items: [] });
      if (p === "/invoices/counts") return ok({ all: 0, todo: 0, draft: 0, issuing: 0, issued: 0, skipped: 0 });
    }
    return invoicesApi(method, p, url, body, can);
  })();
  if (key !== undefined && reply.status < 300) done.set(key, reply);
  return reply;
}
