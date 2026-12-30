// Bán tại quầy giả cho dev:gia (docs/plan/kenh-ban.md, việc A2 đến A6): hóa đơn, phiếu trả, ca làm việc, đúng đường,
// tên trường, mã lỗi, quyền của máy chủ (openapi.yaml, các đường /api/v1/pos). Sống trong bộ nhớ: khởi động lại dev server thì về chưa mở ca, còn các hóa đơn,
// phiếu trả và ca mẫu (tên, SĐT bịa).
// Thử lỗi bằng ô Ghi chú của hóa đơn:
//   "mất mạng"       → máy chủ không trả lời (màn giữ hóa đơn, hiện nút Thử lại);
//   "mạng chập chờn" → máy chủ ghi xong rồi mới rớt mạng: màn tự gửi lại cùng khóa, vẫn chỉ một hóa đơn;
//   "đổi giá"        → lần lưu đầu báo giá vừa đổi (409 campaign_changed), lần sau lưu được.
// Thử ca quên kết: Thêm chi phí khác với lý do có chữ "ca hôm qua" → ca đang mở lùi giờ mở về hôm qua.
import type {
  PosBill,
  PosBillLine,
  PosClosedShift,
  PosReturn,
  PosShift,
  PosShiftExpense,
  PosShiftTotals,
} from "../src/api/types.gen.ts";
import { lineRefund } from "../src/screens/quay/returnMoney.ts";
import { shiftCash, shiftStale } from "../src/screens/quay/shiftMoney.ts";
import { foldText } from "../src/shared/foldText.ts";
import { campaignPrice, quayVariant } from "./fakeDon.ts";
import { khachCuaQuay, recordCounter } from "./fakeKhach.ts";
import { checkCode } from "./fakeKhuyenMai.ts";
import { ago, errOf, ok, uuid, type Reply } from "./reply.ts";
import { accountPerms, type Account } from "./taiKhoanGia.ts";

type Obj = Record<string, unknown>;
type Answer = Reply | { drop: true };

const err = errOf("quay");
const num = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : Number.NaN);
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const digits = (v: string) => v.replace(/\D/gu, "").replace(/^84(?=\d{9}$)/u, "0");
const ME = "Chủ shop";

let shift: PosShift | null = null;
/** Hóa đơn đã lưu, mới nhất đứng đầu. */
export const SALES: PosBill[] = [];
/** Phiếu trả tại quầy, mới nhất đứng đầu. */
export const RETURNS: PosReturn[] = [];
/** Ca đã kết, mới nhất đứng đầu. */
export const CLOSED: PosClosedShift[] = [];
const EXPENSES = new Map<string, PosShiftExpense[]>();
/** Sổ tiền của ca: mỗi hóa đơn, phiếu trả một dòng. */
const TILL: { shiftId: string; kind: "sale" | "refund"; cash: number; bank: number }[] = [];
const done = new Map<string, Reply>();
const flaky = new Set<string>();
let priceWarned = false;

function totalsOf(shiftId: string): PosShiftTotals {
  const of = (kind: "sale" | "refund") => TILL.filter((t) => t.shiftId === shiftId && t.kind === kind);
  const add = (rows: readonly { cash: number; bank: number }[], f: "cash" | "bank") =>
    rows.reduce((s, r) => s + r[f], 0);
  const [sales, refunds] = [of("sale"), of("refund")];
  return {
    saleCount: sales.length,
    revenue: add(sales, "cash") + add(sales, "bank"),
    cashSales: add(sales, "cash"),
    bankSales: add(sales, "bank"),
    cashRefunds: add(refunds, "cash"),
    bankRefunds: add(refunds, "bank"),
    expenses: (EXPENSES.get(shiftId) ?? []).reduce((s, e) => s + e.amount, 0),
  };
}
const expectedCash = (s: PosShift) => shiftCash({ openingCash: s.openingCash, ...totalsOf(s.id) }).expected;

/** Ghi một hóa đơn vào ca `at`; `seed`: hóa đơn mẫu, không trừ tồn, không kiểm mã giảm giá. */
function sell(body: Obj, into: PosShift | null, at: string, can: (p: string) => boolean, seed = false): Reply {
  const manual = (Array.isArray(body.lines) ? body.lines.map(obj) : []).some((l) => num(l.lineDiscount) > 0);
  if ((manual || num(body.orderDiscount) > 0) && !can("order.discount")) return err(403, "forbidden");
  if (into === null) return err(409, "shift_not_open");
  if (!seed && shiftStale(into.openedAt, Date.now())) return err(409, "shift_stale");
  const asked = Array.isArray(body.lines) ? body.lines.map(obj) : [];
  if (asked.length === 0) return err(422, "invalid_input");
  const n = SALES.length + 1;
  const lines: PosBillLine[] = [];
  for (const [i, l] of asked.entries()) {
    const variantId = text(l.variantId);
    const v = quayVariant(variantId);
    const [qty, price, off] = [num(l.qty), num(l.unitPrice), num(l.lineDiscount)];
    if (v === undefined || !(qty >= 1) || Number.isNaN(price) || !(off <= qty * price))
      return err(422, "invalid_input");
    if (!seed) {
      const quote = campaignPrice(variantId);
      const running = v.price - (num(obj(quote?.campaign).unitDiscount) || 0);
      // Giá khác giá đang chạy: phải là giá thu ngân gõ (cần order.price). Đúng giá chiến dịch thì không giảm tay thêm.
      if (price !== running && l.priceTyped !== true) return err(409, "campaign_changed");
      if (price !== running && !can("order.price")) return err(403, "forbidden");
      if (price === running && quote?.campaign !== undefined && off > 0) return err(422, "invalid_input");
    }
    // Bán tại quầy không bán âm.
    if (!seed && qty > v.available) {
      return {
        status: 409,
        body: { error: "out_of_stock", request_id: "gia-quay", variantId, available: v.available },
      };
    }
    const total = qty * price - off;
    lines.push({
      id: uuid(0x73, n * 100 + i),
      variantId,
      sku: v.sku,
      name: v.name,
      color: v.color,
      size: v.size,
      ...(v.cover === undefined ? {} : { thumbnail: v.cover }),
      unitPrice: price,
      qty,
      discount: off,
      total,
      netTotal: total,
      returnedQty: 0,
      refunded: 0,
    });
  }
  const goods = lines.reduce((s, l) => s + l.total, 0);
  const orderDiscount = num(body.orderDiscount);
  if (!(orderDiscount <= goods)) return err(422, "invalid_input");
  const base = goods - orderDiscount;
  let coupon = 0;
  const couponCode = text(body.couponCode);
  if (couponCode !== "") {
    const c = checkCode(couponCode, base);
    if (!c.ok) {
      return {
        status: 422,
        body: { error: "coupon_rejected", request_id: "gia-quay", reason: c.reason ?? "zero_discount" },
      };
    }
    coupon = c.discount;
  }
  const grandTotal = base - coupon;
  if (grandTotal !== body.grandTotal || coupon !== num(body.couponDiscount)) return err(409, "quote_changed");
  const pay = obj(body.payment);
  const [cash, bank] = [num(pay.cash), num(pay.bankTransfer)];
  // Đổi hàng: tiền của phiếu trả trừ vào hóa đơn, ghi thu cùng hình thức với tiền đã chi hoàn.
  const credit = body.returnCredit === undefined ? undefined : obj(body.returnCredit);
  const from = credit === undefined ? undefined : RETURNS.find((r) => r.id === credit.returnId);
  const creditAmount = credit === undefined ? 0 : num(credit.amount);
  if (credit !== undefined) {
    if (from === undefined || Number.isNaN(creditAmount)) return err(422, "invalid_input");
    if (from.shiftId !== into.id) return err(409, "return_credit_other_shift");
    if (from.creditUsedBy !== undefined) return err(409, "return_credit_used");
    if (creditAmount > from.refundAmount) return err(422, "return_credit_exceeds");
  }
  const paid = cash + bank + creditAmount;
  if (paid !== grandTotal) return err(422, paid < grandTotal ? "payment_short" : "invalid_input");
  if (foldText(text(body.note)).includes("doi gia") && !priceWarned) {
    priceWarned = true;
    return err(409, "campaign_changed");
  }
  priceWarned = false;
  // Chiết khấu hóa đơn và mã giảm giá chia về từng dòng theo thành tiền; dòng cuối nhận phần lẻ.
  let left = goods - grandTotal;
  for (const [i, l] of lines.entries()) {
    const share = i === lines.length - 1 || goods === 0 ? left : Math.floor(((goods - grandTotal) * l.total) / goods);
    l.netTotal = l.total - share;
    left -= share;
    if (!seed) quayVariant(l.variantId)?.take(l.qty);
  }
  const customer = obj(body.customer);
  const tendered = Number.isNaN(num(pay.tendered)) ? cash : num(pay.tendered);
  const sale: PosBill = {
    id: uuid(0x71, n),
    code: `DH${String(260_000 + n)}`,
    createdAt: at,
    createdByName: ME,
    sellerName: ME,
    ...(text(customer.customerId) === "" ? {} : { customerId: text(customer.customerId) }),
    customerName: text(customer.name),
    ...(text(customer.phone) === "" ? {} : { customerPhone: text(customer.phone) }),
    lines,
    goods,
    orderDiscount,
    ...(couponCode === "" ? {} : { couponCode }),
    couponDiscount: coupon,
    grandTotal,
    payment: { cash, bankTransfer: bank, tendered, change: Math.max(0, tendered - cash), returnCredit: creditAmount },
    ...(from === undefined ? {} : { creditFrom: { id: from.id, code: from.code } }),
    note: text(body.note),
    shiftId: into.id,
    shiftOpenedAt: into.openedAt,
    returnState: "none",
    returns: [],
    history: [{ at, byName: ME, text: "Lập hóa đơn" }],
  };
  if (from !== undefined) from.creditUsedBy = { id: sale.id, code: sale.code };
  const creditCash = from?.method === "cash" ? creditAmount : 0;
  TILL.push({ shiftId: into.id, kind: "sale", cash: cash + creditCash, bank: bank + creditAmount - creditCash });
  SALES.unshift(sale);
  // Khách có hồ sơ: hóa đơn tính vào lần mua, tổng mua của khách (việc A8). Khách lẻ thì không.
  if (sale.customerId !== undefined) {
    recordCounter(
      sale.customerId,
      { type: "sale", at, code: sale.code, orderId: sale.id, orderCode: sale.code },
      lines.map((l) => ({ ...l, total: l.netTotal })),
    );
  }
  return ok({ orderId: sale.id, code: sale.code, grandTotal }, 201);
}

/** Ghi một phiếu trả tại quầy vào ca `into`: nhập lại kho, chi hoàn. */
function giveBack(body: Obj, into: PosShift | null, at: string, seed = false): Reply {
  if (into === null) return err(409, "shift_not_open");
  if (!seed && shiftStale(into.openedAt, Date.now())) return err(409, "shift_stale");
  const sale = SALES.find((s) => s.id === body.saleId);
  if (sale === undefined) return err(404, "not_found");
  if (sale.returnState === "full") return err(409, "sale_fully_returned");
  const method = body.method === "bank_transfer" ? "bank_transfer" : body.method === "cash" ? "cash" : undefined;
  const fee = num(body.fee);
  const asked = (Array.isArray(body.lines) ? body.lines.map(obj) : []).filter((l) => l.qty !== 0);
  if (method === undefined || Number.isNaN(fee) || asked.length === 0) return err(422, "invalid_input");
  const n = RETURNS.length + 1;
  const picked: { line: PosBillLine; qty: number; refund: number }[] = [];
  for (const l of asked) {
    const line = sale.lines.find((x) => x.id === l.saleLineId);
    const qty = num(l.qty);
    if (line === undefined || !(qty >= 1)) return err(422, "invalid_input");
    const returnable = line.qty - line.returnedQty;
    if (qty > returnable) {
      return err(422, "return_qty_exceeds");
    }
    picked.push({ line, qty, refund: lineRefund(line, qty) });
  }
  const goods = picked.reduce((s, p) => s + p.refund, 0);
  if (fee > goods) return err(422, "fee_exceeds");
  if (goods - fee !== body.refundAmount) return err(422, "refund_mismatch");
  const ret: PosReturn = {
    id: uuid(0x74, n),
    code: `THQ${String(1000 + n)}`,
    createdAt: at,
    createdByName: ME,
    saleId: sale.id,
    saleCode: sale.code,
    ...(sale.customerId === undefined ? {} : { customerId: sale.customerId }),
    customerName: sale.customerName,
    ...(sale.customerPhone === undefined ? {} : { customerPhone: sale.customerPhone }),
    lines: picked.map(({ line, qty, refund }, i) => ({
      id: uuid(0x75, n * 100 + i),
      saleLineId: line.id,
      sku: line.sku,
      name: line.name,
      color: line.color,
      size: line.size,
      ...(line.thumbnail === undefined ? {} : { thumbnail: line.thumbnail }),
      unitPrice: line.unitPrice,
      qty,
      discount: qty * line.unitPrice - refund,
      refund,
    })),
    goods,
    fee,
    refundAmount: goods - fee,
    method,
    note: text(body.note),
    shiftId: into.id,
  };
  for (const { line, qty, refund } of picked) {
    line.returnedQty += qty;
    line.refunded += refund;
    // Khách đưa hàng tại quầy: nhập lại kho ngay.
    if (!seed) quayVariant(line.variantId)?.take(-qty);
  }
  sale.returnState = sale.lines.every((l) => l.returnedQty >= l.qty) ? "full" : "partial";
  sale.returns.push({ id: ret.id, code: ret.code, refundAmount: ret.refundAmount, createdAt: at });
  sale.history.push({ at, byName: ME, text: `Trả hàng, phiếu ${ret.code}` });
  TILL.push({
    shiftId: into.id,
    kind: "refund",
    cash: method === "cash" ? ret.refundAmount : 0,
    bank: method === "cash" ? 0 : ret.refundAmount,
  });
  RETURNS.unshift(ret);
  if (sale.customerId !== undefined) {
    recordCounter(
      sale.customerId,
      { type: "return", at, code: ret.code, orderId: sale.id, orderCode: sale.code },
      picked.map(({ line, qty, refund }) => ({ ...line, qty, total: -refund })),
    );
  }
  return ok(ret, 201);
}

function close(s: PosShift, counted: number, note: string, at: string): PosClosedShift {
  const closed = {
    id: s.id,
    openedAt: s.openedAt,
    closedAt: at,
    cashierName: s.openedByName,
    openingCash: s.openingCash,
    totals: totalsOf(s.id),
    countedCash: counted,
    note,
  };
  CLOSED.unshift(closed);
  return closed;
}

/** Lọc như danh sách hóa đơn: ID, SĐT, khách, sản phẩm, khoảng ngày; rồi cắt trang theo limit và cursor. */
function pageOf<T extends { createdAt: string; customerName: string; customerPhone?: string }>(
  all: readonly T[],
  q: URLSearchParams,
  codeOf: (row: T) => string,
  goodsOf: (row: T) => readonly { name: string; sku: string }[],
): Reply {
  const [code, customer, product] = ["code", "customer", "product"].map((k) => foldText(q.get(k) ?? ""));
  const phone = digits(q.get("phone") ?? "");
  const [from, to] = [Date.parse(q.get("createdFrom") ?? ""), Date.parse(q.get("createdTo") ?? "")];
  const rows = all.filter((r) => {
    const at = Date.parse(r.createdAt);
    const tel = digits(r.customerPhone ?? "");
    return (
      (code === "" || foldText(codeOf(r)).includes(code ?? "")) &&
      (phone === "" || tel === phone) &&
      (customer === "" ||
        foldText(r.customerName).includes(customer ?? "") ||
        (/\d{4,}/u.test(customer ?? "") && tel.includes(digits(customer ?? "")))) &&
      (product === "" || goodsOf(r).some((l) => foldText(`${l.name} ${l.sku}`).includes(product ?? ""))) &&
      (Number.isNaN(from) || at >= from) &&
      (Number.isNaN(to) || at < to)
    );
  });
  return cut(rows, q);
}

function cut(rows: readonly unknown[], q: URLSearchParams, more: Obj = {}): Reply {
  const limit = Math.max(1, Number(q.get("limit") ?? "50") || 50);
  const start = Number(q.get("cursor") ?? "0") || 0;
  return ok({
    items: rows.slice(start, start + limit),
    ...(start + limit < rows.length ? { nextCursor: String(start + limit) } : {}),
    ...more,
  });
}

/** Các ca đã kết trong khoảng ngày kết ca (giờ Việt Nam) và tổng của cả khoảng. */
function closedShifts(q: URLSearchParams): Reply {
  const day = (iso: string) => new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(0, 10);
  const [from, to] = [q.get("from") ?? "", q.get("to") ?? ""];
  const rows = CLOSED.filter((c) => (from === "" || day(c.closedAt) >= from) && (to === "" || day(c.closedAt) <= to));
  const summary = { saleCount: 0, revenue: 0, cashSales: 0, bankSales: 0, cashRefunds: 0, bankRefunds: 0, expenses: 0 };
  let variance = 0;
  for (const c of rows) {
    for (const k of Object.keys(summary) as (keyof typeof summary)[]) summary[k] += c.totals[k];
    variance += c.countedCash - shiftCash({ openingCash: c.openingCash, ...c.totals }).expected;
  }
  return cut(rows, q, { summary: { ...summary, shiftCount: rows.length, variance } });
}

function shiftWrite(id: string, act: string, body: Obj): Reply {
  if (shift?.id !== id) return err(CLOSED.some((c) => c.id === id) ? 409 : 404, "shift_closed");
  if (act === "expenses") {
    const [amount, reason] = [num(body.amount), text(body.reason)];
    if (!(amount > 0) || reason === "") return err(400, "bad_request");
    if (foldText(reason).includes("ca hom qua")) shift = { ...shift, openedAt: ago(24) };
    const list = EXPENSES.get(id) ?? [];
    const e = { id: uuid(0x76, list.length + 1), at: new Date().toISOString(), amount, reason, byName: ME };
    EXPENSES.set(id, [...list, e]);
    return ok(e, 201);
  }
  const counted = num(body.countedCash);
  if (Number.isNaN(counted)) return err(422, "invalid_input");
  const expected = expectedCash(shift);
  if (body.expectedCash !== expected) return err(409, "shift_changed");
  if (counted !== expected && text(body.note) === "") return err(422, "note_required");
  const closed = close(shift, counted, text(body.note), new Date().toISOString());
  shift = null;
  return ok(closed, 201);
}

// ---- Dữ liệu mẫu: ba ca đã kết (khớp, thiếu, thừa tiền), bảy hóa đơn, hai phiếu trả. Tên và SĐT bịa.
// Hóa đơn 15 món là của một khách có hồ sơ ở màn Khách hàng (qa/fakeKhach.ts): để xem bản in dài và lịch sử mua (A7, A8).
const LONG_NAME = "Công Tằng Tôn Nữ Hoàng Thị Bảo Ngọc Quỳnh Anh";
type SeedLine = [variant: number, qty: number, lineDiscount?: number];
function seedSale(
  into: PosShift,
  hoursAgo: number,
  customer: { name: string; phone: string; customerId?: string } | null,
  items: readonly SeedLine[],
  more: { orderDiscount?: number; bank?: number; tendered?: number; note?: string } = {},
): PosBill | undefined {
  const lines = items.flatMap(([k, qty, off = 0]) => {
    const variantId = uuid(0x22, k);
    const v = quayVariant(variantId);
    return v === undefined ? [] : [{ variantId, qty, unitPrice: v.price, lineDiscount: off }];
  });
  const orderDiscount = more.orderDiscount ?? 0;
  const grandTotal = lines.reduce((s, l) => s + l.qty * l.unitPrice - l.lineDiscount, 0) - orderDiscount;
  const bankTransfer = more.bank ?? 0;
  const cash = grandTotal - bankTransfer;
  const r = sell(
    {
      lines,
      orderDiscount,
      couponDiscount: 0,
      grandTotal,
      payment: { cash, bankTransfer, tendered: more.tendered ?? cash },
      note: more.note ?? "",
      ...(customer === null ? {} : { customer }),
    },
    into,
    ago(hoursAgo),
    () => true,
    true,
  );
  return r.status === 201 ? SALES[0] : undefined;
}
function seedReturn(
  into: PosShift,
  hoursAgo: number,
  sale: PosBill | undefined,
  qtys: readonly number[],
  fee: number,
  method: string,
  note: string,
) {
  if (sale === undefined) return;
  const lines = sale.lines.map((l, i) => ({ saleLineId: l.id, qty: qtys[i] ?? 0 }));
  const goods = sale.lines.reduce((s, l, i) => s + lineRefund(l, qtys[i] ?? 0), 0);
  giveBack({ saleId: sale.id, lines, fee, refundAmount: goods - fee, method, note }, into, ago(hoursAgo), true);
}
function seedShift(
  n: number,
  openedHoursAgo: number,
  openingCash: number,
  fill: (s: PosShift) => void,
  off: number,
  note: string,
) {
  const s = { id: uuid(0x70, 100 + n), openedAt: ago(openedHoursAgo), openingCash, openedByName: ME };
  fill(s);
  close(s, expectedCash(s) + off, note, ago(openedHoursAgo - 9));
}
const spend = (s: PosShift, hoursAgo: number, amount: number, reason: string) => {
  const list = EXPENSES.get(s.id) ?? [];
  EXPENSES.set(s.id, [...list, { id: uuid(0x76, 900 + list.length), at: ago(hoursAgo), amount, reason, byName: ME }]);
};
const MAU = { name: "Trần Thị Mẫu", phone: "0900000102" };
/** Khách có hồ sơ mua hóa đơn 15 món. */
export const QUAY_CUSTOMER = 5;
/** 15 mã khác nhau (mẫu g, size z → g * 10 + z), vài dòng có chiết khấu. */
const FIFTEEN: readonly SeedLine[] = Array.from({ length: 15 }, (_, i): SeedLine => {
  const variant = Math.floor(i / 3) * 10 + (i % 3);
  return i % 4 === 1 ? [variant, 1 + (i % 2), 15_000] : [variant, 1 + (i % 2)];
});

seedShift(
  1,
  81,
  2_000_000,
  (s) => {
    seedSale(s, 79, null, [[0, 1]], { tendered: 500_000 });
    seedSale(s, 78, khachCuaQuay(QUAY_CUSTOMER) ?? null, FIFTEEN, { orderDiscount: 150_000, tendered: 8_500_000 });
    seedSale(
      s,
      77,
      { name: LONG_NAME, phone: "0900000101" },
      [
        [1, 2],
        [10, 1, 20_000],
        [11, 1],
        [20, 3],
        [30, 1],
        [40, 2, 50_000],
      ],
      {
        orderDiscount: 100_000,
        bank: 1_000_000,
        note: "Khách lấy hóa đơn giấy, gói quà riêng từng món, hẹn quay lại đổi size nếu không vừa",
      },
    );
  },
  0,
  "",
);
seedShift(
  2,
  57,
  2_000_000,
  (s) => {
    const bill = seedSale(
      s,
      55,
      MAU,
      [
        [2, 2],
        [12, 1],
      ],
      { orderDiscount: 30_000 },
    );
    seedSale(s, 54, MAU, [[21, 1]], { bank: quayVariant(uuid(0x22, 21))?.price ?? 0 });
    seedReturn(s, 52, bill, [1, 0], 20_000, "cash", "Khách đổi ý, áo còn nguyên tem");
    spend(s, 53, 35_000, "Mua túi giấy");
  },
  -20_000,
  "Thối nhầm cho khách 20.000",
);
seedShift(
  3,
  33,
  1_500_000,
  (s) => {
    const bill = seedSale(s, 31, { name: "Lê Văn Thử", phone: "0900000103" }, [[31, 2]], {});
    seedReturn(s, 29, bill, [2], 0, "bank_transfer", "Hàng lỗi đường may, trả hết");
    seedSale(
      s,
      28,
      null,
      [
        [41, 1],
        [22, 1],
      ],
      {},
    );
    spend(s, 30, 50_000, "Trả tiền ship hộ");
  },
  10_000,
  "Thừa 10.000, chưa rõ hóa đơn nào",
);

/** Quyền của từng đường, như bảng route của máy chủ. */
function needs(method: string, path: string): readonly string[] {
  if (method === "GET" && path === "/pos/shifts/current") return ["pos.sell", "pos.shift"];
  if (path.startsWith("/pos/shifts")) return ["pos.shift"];
  return path.startsWith("/pos/returns") ? ["pos.return"] : ["pos.sell"];
}

/** Trả lời giả cho /api/v1/pos/*; undefined: đường khác. */
export function quayGia(
  method: string,
  url: URL,
  body: Obj,
  key: string | undefined,
  account: Account,
): Answer | undefined {
  const path = url.pathname.replace("/api/v1", "");
  if (!path.startsWith("/pos/")) return undefined;
  const perms = accountPerms(account, []);
  const can = (p: string) => perms.includes(p);
  if (!needs(method, path).some(can)) return err(403, "forbidden");
  const q = url.searchParams;
  switch (`${method} ${path}`) {
    case "GET /pos/shifts/current":
      return ok({ shift });
    case "GET /pos/shifts":
      return closedShifts(q);
    case "POST /pos/shifts": {
      if (shift !== null) return err(409, "shift_already_open");
      const openingCash = num(body.openingCash);
      if (Number.isNaN(openingCash)) return err(422, "invalid_input");
      shift = { id: uuid(0x70, CLOSED.length + 1), openedAt: new Date().toISOString(), openingCash, openedByName: ME };
      return ok(shift, 201);
    }
    case "GET /pos/sales":
      return pageOf(
        SALES,
        q,
        (s) => s.code,
        (s) => s.lines,
      );
    case "GET /pos/returns":
      return pageOf(
        RETURNS,
        q,
        (r) => `${r.code} ${r.saleCode}`,
        (r) => r.lines,
      );
    case "POST /pos/returns": {
      const old = key === undefined ? undefined : done.get(key);
      if (old !== undefined) return old;
      const r = giveBack(body, shift, new Date().toISOString());
      if (key !== undefined && r.status === 201) done.set(key, r);
      return r;
    }
    case "POST /pos/sales": {
      const note = foldText(text(body.note));
      if (note.includes("mat mang")) return { drop: true };
      const old = key === undefined ? undefined : done.get(key);
      if (old !== undefined) return old;
      const r = sell(body, shift, new Date().toISOString(), can);
      if (key !== undefined && r.status < 500 && r.status !== 409) done.set(key, r);
      if (note.includes("mang chap chon") && r.status === 201 && key !== undefined && !flaky.has(key)) {
        flaky.add(key);
        return { drop: true };
      }
      return r;
    }
    default:
  }
  const one = /^\/pos\/(sales|returns|shifts)\/([^/]+)(?:\/(expenses|close))?$/u.exec(path);
  const [, kind, id = "", act] = one ?? [];
  if (kind === "sales" && method === "GET" && act === undefined) {
    const sale = SALES.find((s) => s.id === id);
    return sale === undefined ? err(404, "not_found") : ok(sale);
  }
  if (kind === "shifts" && method === "GET" && act === undefined) {
    return shift?.id === id
      ? ok({ shift, totals: totalsOf(id), expenses: EXPENSES.get(id) ?? [] })
      : err(404, "not_found");
  }
  if (kind === "shifts" && method === "POST" && act !== undefined) {
    const old = key === undefined ? undefined : done.get(key);
    if (old !== undefined) return old;
    const r = shiftWrite(id, act, body);
    if (key !== undefined && r.status === 201) done.set(key, r);
    return r;
  }
  return err(404, "not_found");
}
