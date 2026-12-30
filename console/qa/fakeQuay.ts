// Bán tại quầy giả cho dev:gia (docs/plan/kenh-ban.md, việc A2): ca làm việc và lệnh bán, đúng đường đề xuất ở
// src/screens/quay/pendingApi.ts. Sống trong bộ nhớ: khởi động lại dev server thì về chưa mở ca, chưa có hóa đơn.
// Thử lỗi bằng ô Ghi chú của hóa đơn:
//   "mất mạng"       → máy chủ không trả lời (màn giữ hóa đơn, hiện nút Thử lại);
//   "mạng chập chờn" → máy chủ ghi xong rồi mới rớt mạng: màn tự gửi lại cùng khóa, vẫn chỉ một hóa đơn;
//   "đổi giá"        → lần lưu đầu báo giá vừa đổi (409 campaign_changed), lần sau lưu được.
import { quayVariant } from "./fakeDon.ts";
import { checkCode } from "./fakeKhuyenMai.ts";
import { errOf, ok, uuid, type Reply } from "./reply.ts";
import type { Account } from "./taiKhoanGia.ts";

type Obj = Record<string, unknown>;
type Answer = Reply | { drop: true };

/** Khóa quyền tạm của Bán tại quầy; bản giả chỉ cấp cho tài khoản chủ. */
export const POS_SELL = "order.create";

const err = errOf("quay");
const num = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : Number.NaN);
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const fold = (v: unknown) => (typeof v === "string" ? v.normalize("NFC").toLowerCase() : "");

let shift: Obj | null = null;
/** Hóa đơn đã lưu, mới nhất đứng đầu (màn danh sách làm ở việc A3). */
export const SALES: Obj[] = [];
const done = new Map<string, Reply>();
const flaky = new Set<string>();
let priceWarned = false;

function sell(body: Obj): Reply {
  if (shift === null) return err(409, "shift_not_open");
  const lines = Array.isArray(body.lines) ? body.lines.map(obj) : [];
  if (lines.length === 0) return err(422, "invalid_input");
  let goods = 0;
  for (const l of lines) {
    const v = quayVariant(String(l.variantId));
    const [qty, price, off] = [num(l.qty), num(l.unitPrice), num(l.lineDiscount)];
    if (v === undefined || !(qty >= 1) || Number.isNaN(price) || !(off <= qty * price))
      return err(422, "invalid_input");
    // Bán tại quầy không bán âm.
    if (qty > v.available) {
      return {
        status: 409,
        body: { error: "insufficient_stock", request_id: "gia-quay", variantId: l.variantId, available: v.available },
      };
    }
    goods += qty * price - off;
  }
  const orderDiscount = num(body.orderDiscount);
  if (!(orderDiscount <= goods)) return err(422, "invalid_input");
  const base = goods - orderDiscount;
  let coupon = 0;
  if (typeof body.couponCode === "string" && body.couponCode !== "") {
    const c = checkCode(body.couponCode, base);
    if (!c.ok || c.discount !== body.couponDiscount) {
      return {
        status: 422,
        body: { error: "coupon_rejected", request_id: "gia-quay", reason: c.reason ?? "zero_discount" },
      };
    }
    coupon = c.discount;
  }
  const grandTotal = base - coupon;
  if (grandTotal !== body.grandTotal) return err(422, "invalid_input");
  const pay = obj(body.payment);
  if (num(pay.cash) + num(pay.bankTransfer) !== grandTotal) return err(422, "payment_short");
  if (fold(body.note).includes("đổi giá") && !priceWarned) {
    priceWarned = true;
    return err(409, "campaign_changed");
  }
  priceWarned = false;
  for (const l of lines) quayVariant(String(l.variantId))?.take(num(l.qty));
  const n = SALES.length + 1;
  const sale = {
    orderId: uuid(0x71, n),
    code: `DH${String(260_000 + n)}`,
    grandTotal,
    channel: "store",
    label: "delivered",
    shiftId: shift.id,
    createdAt: new Date().toISOString(),
    request: body,
  };
  SALES.unshift(sale);
  return ok({ orderId: sale.orderId, code: sale.code, grandTotal }, 201);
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
  if (account !== "chu") return err(403, "forbidden");
  switch (`${method} ${path}`) {
    case "GET /pos/shifts/current":
      return ok({ shift });
    case "POST /pos/shifts": {
      if (shift !== null) return err(409, "shift_already_open");
      const openingCash = num(body.openingCash);
      if (Number.isNaN(openingCash)) return err(422, "invalid_input");
      shift = { id: uuid(0x70, 1), openedAt: new Date().toISOString(), openingCash, openedByName: "Chủ shop" };
      return ok(shift, 201);
    }
    case "POST /pos/sales": {
      const note = fold(body.note);
      if (note.includes("mất mạng")) return { drop: true };
      const old = key === undefined ? undefined : done.get(key);
      if (old !== undefined) return old;
      const r = sell(body);
      if (key !== undefined && r.status < 500 && r.status !== 409) done.set(key, r);
      if (note.includes("mạng chập chờn") && r.status === 201 && key !== undefined && !flaky.has(key)) {
        flaky.add(key);
        return { drop: true };
      }
      return r;
    }
    default:
      return err(404, "not_found");
  }
}
