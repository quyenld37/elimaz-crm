// Luật thuần của form thêm, sửa đơn (plan việc 3): đọc ô chiết khấu, tính tiền, ô nào còn thiếu. Tiền tính bằng
// len-don/pricing.ts (khớp máy chủ); máy chủ vẫn kiểm lại hết.
import type {
  CreateOrderRequest,
  LineCampaign,
  Order,
  OrderPrepaid,
  UpdateOrderRequest,
  VariantSearchHit,
} from "../../api";
import { isMasked, phonePatch } from "../../shared/phone";
import { addressOf, type AddressInput } from "../len-don/orderRules";
import { PricingError, compute, type Totals } from "../len-don/pricing";
import { cleanPhone, formatCount, formatMoney, moneyInput, parseMoney, thumbSrc } from "../../shared/khung";

export type Unit = "đ" | "%";
export interface Discount {
  text: string;
  unit: Unit;
}
export const NO_DISCOUNT: Discount = { text: "", unit: "đ" };

/** Số tiền giảm của ô chiết khấu trên `base`; phần trăm làm tròn xuống; ô sai dạng hay quá 100% → null. */
export function discountOf(d: Discount, base: number): number | null {
  if (d.text.trim() === "") return 0;
  if (d.unit === "đ") return parseMoney(d.text);
  const pct = Number(d.text.trim().replace(",", "."));
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  // Tính bằng phần vạn: 12,5% của 399.000 không dính số lẻ của dấu phẩy động.
  return Math.floor((base * Math.round(pct * 100)) / 10_000);
}

/** Chữ dưới giá ở ô tìm sản phẩm: vì sao không chọn được, hay còn bao nhiêu. */
export function hitText(v: Pick<VariantSearchHit, "sellable" | "saleStatus" | "available">): string {
  if (!v.sellable) return v.saleStatus === "out_of_stock" ? "Hết hàng" : "Ngừng bán";
  if (v.available === undefined) return "";
  return v.available <= 0 ? "Hết hàng" : `Tồn ${formatCount(v.available)}`;
}

export interface EditLine {
  key: number;
  itemId?: string;
  variantId: string;
  sku: string;
  name: string;
  thumb: string | undefined;
  /** Giá bán đang tính. */
  price: number;
  /** Giá đang có ở sản phẩm hoặc ở dòng đã lưu; khác `price` là nhân viên vừa sửa. */
  base: number;
  /** Chữ trong ô giá bán. */
  priceText: string;
  /** Bán được tối đa bao nhiêu cho đơn này (gồm phần đơn đang giữ); không biết → undefined. */
  available?: number | undefined;
  qty: string;
  discount: Discount;
  /** Chiến dịch đang áp (campaignLines.ts); có thì `discount` là phần giảm của nó. */
  campaign?: LineCampaign | undefined;
  /** Nhân viên đã gõ giá hay chiết khấu: không tự áp chiến dịch nữa. */
  manual?: boolean;
}

export const qtyOf = (l: Pick<EditLine, "qty">) => (/^\d{1,4}$/u.test(l.qty.trim()) ? Number(l.qty) : 0);

export interface FormMoney {
  totals: Totals | null;
  /** Tiền giảm từng dòng, theo key. */
  lineDiscount: ReadonlyMap<number, number>;
  lineErrors: ReadonlyMap<number, string>;
  orderDiscount: number;
  /** Tiền còn lại để tính mã giảm giá: sau giảm dòng và giảm cả đơn. */
  couponBase: number;
  orderError: string | null;
  shipError: string | null;
  shippingFee: number;
}

export function formMoney(
  lines: readonly EditLine[],
  order: Discount,
  couponDiscount: number,
  shipText: string,
): FormMoney {
  const lineErrors = new Map<number, string>();
  const lineDiscount = new Map<number, number>();
  for (const l of lines) {
    const qty = qtyOf(l);
    const gross = qty * l.price;
    const d = discountOf(l.discount, gross);
    lineDiscount.set(l.key, d ?? 0);
    if (parseMoney(l.priceText) === null) lineErrors.set(l.key, "Nhập giá bán bằng số, ví dụ 399.000");
    else if (qty < 1) lineErrors.set(l.key, "Số lượng từ 1 trở lên");
    else if (d === null) lineErrors.set(l.key, "Chiết khấu chưa đúng");
    else if (d > gross) lineErrors.set(l.key, "Chiết khấu lớn hơn tiền hàng");
  }
  const goods = lines.reduce((n, l) => n + qtyOf(l) * l.price - (lineDiscount.get(l.key) ?? 0), 0);
  const od = discountOf(order, Math.max(0, goods));
  const fee = shipText.trim() === "" ? 0 : parseMoney(shipText);
  const orderDiscount = od ?? 0;
  let couponBase = Math.max(0, goods - orderDiscount);
  const orderError =
    od === null
      ? "Chiết khấu chưa đúng"
      : orderDiscount + couponDiscount > Math.max(0, goods)
        ? "Chiết khấu lớn hơn tiền hàng"
        : null;
  const shipError = fee === null ? "Phí ship chưa đúng" : null;
  const out = { lineDiscount, lineErrors, orderDiscount, couponBase, orderError, shipError, shippingFee: fee ?? 0 };
  if (lineErrors.size > 0 || orderError !== null || shipError !== null) return { ...out, totals: null };
  try {
    const input = {
      lines: lines.map((l) => ({
        key: l.key,
        qty: qtyOf(l),
        unitPrice: l.price,
        lineDiscount: lineDiscount.get(l.key) ?? 0,
      })),
      orderDiscount,
      couponDiscount,
      shippingFee: fee ?? 0,
    };
    const totals = compute(input);
    const free = lines.filter((l) => l.campaign?.allowCoupon !== false).map((l) => l.key);
    if (free.length < lines.length) {
      // Dòng của chiến dịch cấm mã nằm ngoài: nền mã là tiền còn lại của các dòng kia, chưa trừ mã.
      const before = compute({ ...input, couponDiscount: 0 });
      couponBase = before.lines.reduce((n, l) => n + (free.includes(l.key) ? l.net : 0), 0);
    }
    return { ...out, couponBase, totals };
  } catch (e) {
    if (e instanceof PricingError) return { ...out, totals: null, orderError: "Số tiền quá lớn, xem lại" };
    throw e;
  }
}

export const NO_PREPAID: OrderPrepaid = { deposit: 0, bankTransfer: 0 };

/**
 * Tiền khách đã trả trong khối Thu người nhận. Đơn có thể đã nhận nhiều hơn số trừ vào tiền thu (chuyển khoản sau khi gửi
 * hãng thì thu hộ giữ nguyên; chuyển thừa): chỉ phần trừ thật (prepaidTotal) mới hiện thành dòng trừ, lấy đặt cọc trước rồi
 * tới chuyển khoản; `extra` là phần đã nhận mà không trừ vào tiền thu, nằm ở khoản phải hoàn. `other`: tiền thu cách khác.
 */
export function prepaidShown(prepaidTotal: number, p: OrderPrepaid) {
  const deposit = Math.min(p.deposit, prepaidTotal);
  const bankTransfer = Math.min(p.bankTransfer, prepaidTotal - deposit);
  return {
    deposit,
    bankTransfer,
    other: prepaidTotal - deposit - bankTransfer,
    extra: Math.max(0, p.deposit + p.bankTransfer - prepaidTotal),
  };
}

export interface PrepaidCheck {
  /** Hai số tiền trong ô; null: có ô sai dạng. */
  value: OrderPrepaid | null;
  depositError: string | null;
  bankError: string | null;
  /** Thu khách; null: chưa có tổng đơn, hay có ô sai dạng. */
  collect: number | null;
}

/**
 * Hai ô Tiền đặt cọc, Tiền chuyển khoản (plan việc 17). `had`: số đơn đang có. `other`: tiền đã thu cách khác (tiền mặt, cấn
 * trừ đổi hàng), luôn trừ vào Thu khách nhưng chỉ chặn khi nhân viên ghi thêm tiền, như máy chủ. `locked`: hai ô đang tắt.
 * `floor`: tiền chuyển khoản Hệ thống đã ghi, không gõ thấp hơn được.
 */
export function prepaidCheck(p: {
  deposit: string;
  bank: string;
  grand: number | null;
  had: OrderPrepaid;
  other: number;
  locked: boolean;
  floor?: number;
}): PrepaidCheck {
  const read = (t: string) => (t.trim() === "" ? 0 : parseMoney(t));
  const deposit = p.locked ? p.had.deposit : read(p.deposit);
  const bankTransfer = p.locked ? p.had.bankTransfer : read(p.bank);
  if (deposit === null || bankTransfer === null) {
    const bad = "Nhập số tiền bằng số, ví dụ 200.000";
    return {
      value: null,
      depositError: deposit === null ? bad : null,
      bankError: bankTransfer === null ? bad : null,
      collect: null,
    };
  }
  const value = { deposit, bankTransfer };
  const floor = p.floor ?? 0;
  const tooLow = !p.locked && bankTransfer < floor ? `Hệ thống đã ghi nhận ${formatMoney(floor)} chuyển khoản` : null;
  const ok = { value, depositError: null, bankError: tooLow };
  if (p.grand === null) return { ...ok, collect: null };
  const sum = deposit + bankTransfer;
  const was = p.had.deposit + p.had.bankTransfer;
  const collect = p.grand - sum - p.other;
  if (tooLow !== null) return { ...ok, collect };
  const total = formatMoney(p.grand);
  const error =
    p.locked || !(sum > p.grand || (sum > was && collect < 0))
      ? null
      : samePrepaid(value, p.had)
        ? `Khách đã trả trước ${formatMoney(sum)}, lớn hơn tổng đơn ${total}`
        : p.other > 0
          ? `Cộng cả ${formatMoney(p.other)} đã thu trước đó thì lớn hơn tổng đơn ${total}`
          : `Tiền trả trước ${formatMoney(sum)} lớn hơn tổng đơn ${total}`;
  // Câu lỗi nằm dưới ô có tiền, để ở form gọn (ô trống thì ẩn) luôn thấy.
  return bankTransfer > 0 ? { ...ok, bankError: error, collect } : { ...ok, depositError: error, collect };
}

const samePrepaid = (a: OrderPrepaid, b: OrderPrepaid) => a.deposit === b.deposit && a.bankTransfer === b.bankTransfer;

/**
 * Phần `prepaid` của thân sửa đơn. Đổi tiền thì gửi; đơn đang có tiền trả trước mà sửa ô khác (`edited`) cũng gửi, để máy
 * chủ so lại với tổng mới. Đơn đã gửi hãng, đã hủy (`locked`): không gửi.
 */
export function prepaidPatch(
  value: OrderPrepaid | null,
  had: OrderPrepaid,
  edited: boolean,
  locked: boolean,
): { prepaid?: OrderPrepaid } {
  if (locked || value === null) return {};
  const paid = had.deposit + had.bankTransfer > 0;
  return !samePrepaid(value, had) || (edited && paid) ? { prepaid: value } : {};
}

export type AddressField = "phone" | "name" | "line" | "province" | "ward";

/**
 * Ô địa chỉ còn thiếu và câu nói cách sửa. `full`: đơn sẽ thành Đã xác nhận, hoặc đơn đang có địa chỉ. `kept`: SĐT của
 * đơn đang sửa; số che chỉ được giữ khi y nguyên số đó.
 */
export function addressErrors(a: AddressInput, full: boolean, kept?: string): Partial<Record<AddressField, string>> {
  const e: Partial<Record<AddressField, string>> = {};
  const phone = cleanPhone(a.phone);
  if (phone === "") e.phone = "Nhập số điện thoại";
  else if (isMasked(phone)) {
    if (phone !== kept) e.phone = "Gõ lại đủ số điện thoại";
  } else if (!/^\+?\d{8,15}$/u.test(phone)) e.phone = "Số điện thoại gồm 8 đến 15 số";
  if (a.name.trim() === "") e.name = "Nhập tên khách";
  const started = a.line.trim() !== "" || a.provinceCode !== "" || a.oldArea !== undefined;
  if ((full || started) && a.line.trim() === "") e.line = "Nhập số nhà, tên đường";
  if (full && a.provinceCode === "") e.province = "Chọn tỉnh, thành phố";
  // Chọn dở địa chỉ cũ thì chưa đổi được sang xã mới: chặn, không lặng lẽ bỏ.
  if ((full || a.oldArea !== undefined) && a.wardCode === "") e.ward = "Chọn xã, phường";
  return e;
}

/**
 * Ô địa chỉ của đơn lên từ Hộp chat: khách của hội thoại đã biết nên chưa có địa chỉ vẫn lưu được ở trạng thái chưa xác
 * nhận. `base`: SĐT, tên đang có của khách. Máy chủ chỉ nhận SĐT, tên người nhận cùng địa chỉ, nên sửa hai ô đó mà chưa có
 * số nhà thì báo, không bỏ chữ vừa gõ.
 */
export function chatAddressErrors(
  a: AddressInput,
  confirmed: boolean,
  base: { phone: string; name: string },
): Partial<Record<AddressField, string>> {
  if (confirmed || a.line.trim() !== "" || a.provinceCode !== "" || a.oldArea !== undefined)
    return addressErrors(a, confirmed, base.phone);
  const untouched = cleanPhone(a.phone) === cleanPhone(base.phone) && a.name.trim() === base.name.trim();
  return untouched ? {} : { line: "Nhập số nhà, tên đường để lưu được SĐT, tên vừa sửa" };
}

/** Thân sửa đơn đem gửi: bỏ SĐT đang che khỏi địa chỉ (`old` là SĐT của đơn đang sửa). */
export function safeUpdate({ shipAddress, ...req }: UpdateOrderRequest, old: string): UpdateOrderRequest {
  if (shipAddress === undefined) return req;
  const { phone = "", ...rest } = shipAddress;
  return { ...req, shipAddress: { ...rest, ...phonePatch(old, phone) } };
}

/**
 * Thân tạo đơn đem gửi (quy ước PQ-6): SĐT đang che thì không gửi, máy chủ tự lấy số thật theo đơn gốc hay mã khách.
 * `copiedFrom`: đơn đang copy, chưa đổi khách. `phoneFrom`: đơn mà số che trong ô được lấy ra.
 */
export function safeCreate(
  { shipAddress, ...req }: CreateOrderRequest,
  { copiedFrom, phoneFrom }: { copiedFrom?: string | undefined; phoneFrom?: string | undefined } = {},
): CreateOrderRequest {
  const out: CreateOrderRequest = { ...req, ...(copiedFrom === undefined ? {} : { copiedFromOrderId: copiedFrom }) };
  if (shipAddress === undefined) return out;
  const { phone = "", ...rest } = shipAddress;
  if (!isMasked(phone)) return { ...out, shipAddress };
  return { ...out, shipAddress: rest, ...(phoneFrom === undefined ? {} : { phoneFromOrderId: phoneFrom }) };
}

/** Giá trị đầu của form Thêm đơn khi copy một đơn (plan việc 2, Copy đơn hàng). */
export interface FormDraft {
  /** Mã đơn gốc. */
  fromCode: string;
  fromId: string;
  customerId: string;
  address: AddressInput;
  lines: EditLine[];
  orderDiscount: Discount;
  trafficSourceId: string;
  careBy: string;
  carrierNote: string;
  staffNote: string;
  /** Câu báo vàng: phần đã đổi so với đơn gốc vì người copy thiếu quyền; "": không đổi gì. */
  notice: string;
}

/**
 * Không mang theo: mã đơn, trạng thái, vận đơn, mã giảm giá, phí ship, tiền đã trả trước. SĐT đang che giữ nguyên dạng
 * che trong ô; không gõ lại thì safeCreate bỏ khỏi thân gửi.
 * `keep`: thiếu quyền chiết khấu thì bỏ giảm tay; thiếu quyền sửa giá thì lấy giá niêm yết hiện tại (`listPrice`, theo
 * variantId), vì máy chủ từ chối giá khác. Không tìm thấy giá thì giữ giá cũ để xem, không gửi.
 */
export function copyDraft(
  o: Order,
  keep = { discount: true, price: true },
  listPrice: ReadonlyMap<string, number> = new Map(),
): FormDraft {
  const address = addressOf(o.shipAddress);
  const off = (n: number | undefined): Discount =>
    !keep.discount || (n ?? 0) === 0 ? NO_DISCOUNT : { text: moneyInput(n), unit: "đ" };
  let repriced = 0;
  const lines = o.items.map((it, i) => {
    const price = keep.price ? it.unitPrice : (listPrice.get(it.variantId) ?? it.unitPrice);
    if (price !== it.unitPrice) repriced += 1;
    return {
      key: i,
      variantId: it.variantId,
      sku: it.sku,
      name: it.name,
      thumb: thumbSrc(it.thumbnail),
      price,
      // Giữ đúng đơn giá của đơn gốc: -1 không bao giờ bằng giá bán nên dòng luôn gửi kèm unitPrice.
      base: keep.price ? -1 : price,
      priceText: moneyInput(price),
      qty: String(it.qty),
      // Giảm chiến dịch không chép: form hỏi lại giá chiến dịch lúc này.
      discount: it.campaign === undefined ? off(it.lineDiscount) : NO_DISCOUNT,
    };
  });
  const dropped =
    !keep.discount &&
    ((o.orderDiscount ?? 0) > 0 || o.items.some((it) => it.campaign === undefined && (it.lineDiscount ?? 0) > 0));
  const notice = [
    repriced > 0 ? `Bạn không có quyền sửa giá nên ${String(repriced)} sản phẩm lấy giá bán hiện tại.` : "",
    dropped ? "Bạn không có quyền sửa chiết khấu nên đơn copy đã bỏ giảm giá của đơn gốc." : "",
  ];
  return {
    fromCode: o.code,
    fromId: o.id,
    customerId: o.customerId,
    address,
    lines,
    orderDiscount: off(o.orderDiscount),
    trafficSourceId: o.trafficSourceId ?? "",
    careBy: o.careBy?.id ?? "",
    carrierNote: o.carrierNote ?? "",
    staffNote: `Copy từ đơn hàng ${o.code}`,
    notice: notice.filter((x) => x !== "").join(" "),
  };
}

/**
 * Nhân viên bán hàng lúc mở form. Đơn mới: người của đơn được copy, không có thì người đang tạo đơn (chủ shop chốt
 * 01/01/2027). Đơn có sẵn: giữ đúng người của đơn, chưa giao ai thì vẫn để trống.
 */
export function firstCareBy(order: Order | undefined, given: string | undefined, me: string): string {
  if (order !== undefined) return order.careBy?.id ?? "";
  return given === undefined || given === "" ? me : given;
}
