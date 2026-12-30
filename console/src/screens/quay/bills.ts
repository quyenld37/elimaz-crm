// Các hóa đơn đang mở của màn Bán lẻ: lưu trên máy đang dùng (localStorage), tải lại trang không mất. Chưa bấm Lưu thì
// chưa có gì ở máy chủ, chưa giữ hàng (docs/plan/kenh-ban.md, việc A2 bước 7).
import type { CreatePosSaleRequest } from "../../api";
import type { DiscountKind } from "./posMoney";

export interface BillLine {
  variantId: string;
  sku: string;
  barcode: string;
  name: string;
  color: string;
  size: string;
  thumb?: string;
  /** Giá niêm yết lúc thêm món. */
  listPrice: number;
  /** Giá nhân viên sửa tay; trống là theo giá đang chạy. */
  price: string;
  qty: string;
  discount: string;
  discountKind: DiscountKind;
  /** Số bán được lúc thêm món; màn hỏi lại số mới khi mở. */
  available?: number;
}

export interface BillCustomer {
  /** Khách cũ tìm thấy theo SĐT. */
  id: string;
  code: string;
  phone: string;
  name: string;
  gender: string;
  birthday: string;
  sourceId: string;
  address: string;
  note: string;
}

export interface Bill {
  id: string;
  /** Số trên tab: "Hóa đơn 1". */
  no: number;
  lines: BillLine[];
  discount: string;
  discountKind: DiscountKind;
  /** Chữ đang gõ ở ô Coupon. */
  couponText: string;
  /** Mã đã bấm kiểm tra. */
  coupon: string;
  cashOn: boolean;
  cash: string;
  bankOn: boolean;
  /** null: chưa gõ, tự bằng phần còn lại sau tiền mặt. */
  bank: string | null;
  note: string;
  /** NV bán hàng; trống là người đang đăng nhập. */
  sellerId: string;
  customer: BillCustomer;
  /** Đổi hàng: tiền của một phiếu trả tại quầy trừ vào hóa đơn này (việc A5). */
  credit?: BillCredit;
  /**
   * Lệnh lưu đã gửi mà chưa rõ kết quả: khóa chống ghi trùng và đúng nội dung đã gửi. Còn thì hóa đơn bị khóa sửa, bấm
   * Lưu là gửi lại y nguyên (kể cả sau khi tải lại trang), để máy chủ không ghi hai hóa đơn.
   */
  sending?: { key: string; body: CreatePosSaleRequest };
}

export interface BillCredit {
  returnId: string;
  /** Mã phiếu trả. */
  code: string;
  /** Tiền trả khách của phiếu. */
  amount: number;
}

export interface BillsState {
  bills: Bill[];
  activeId: string;
}

export const EMPTY_CUSTOMER: BillCustomer = {
  id: "",
  code: "",
  phone: "",
  name: "",
  gender: "",
  birthday: "",
  sourceId: "",
  address: "",
  note: "",
};

export function newBill(no: number, id: string = crypto.randomUUID()): Bill {
  return {
    id,
    no,
    lines: [],
    discount: "",
    discountKind: "money",
    couponText: "",
    coupon: "",
    cashOn: true,
    cash: "",
    bankOn: false,
    bank: null,
    note: "",
    sellerId: "",
    customer: EMPTY_CUSTOMER,
  };
}

/** Hóa đơn còn trống: đóng không cần hỏi lại. */
export function isEmptyBill(b: Bill): boolean {
  const c = b.customer;
  return b.lines.length === 0 && b.note === "" && c.phone === "" && c.name === "" && b.credit === undefined;
}

export interface PickedVariant {
  variantId: string;
  sku: string;
  barcode: string;
  name: string;
  color: string;
  size: string;
  thumb?: string | undefined;
  listPrice: number;
  available?: number | undefined;
}

/** Thêm món: đã có trong bảng thì tăng số lượng lên 1; dòng đó đứng đầu bảng. */
export function addLine(lines: readonly BillLine[], v: PickedVariant): BillLine[] {
  const had = lines.find((l) => l.variantId === v.variantId);
  const rest = lines.filter((l) => l !== had);
  const fresh = {
    variantId: v.variantId,
    sku: v.sku,
    barcode: v.barcode,
    name: v.name,
    color: v.color,
    size: v.size,
    listPrice: v.listPrice,
    ...(v.thumb === undefined ? {} : { thumb: v.thumb }),
    ...(v.available === undefined ? {} : { available: v.available }),
  };
  if (had === undefined) return [{ ...fresh, price: "", qty: "1", discount: "", discountKind: "money" }, ...rest];
  const n = /^\d+$/u.test(had.qty.trim()) ? Number(had.qty) + 1 : 1;
  return [{ ...had, ...fresh, qty: String(n) }, ...rest];
}

/** Mở thêm hóa đơn: số nhỏ nhất chưa dùng. */
export function openBill(s: BillsState): BillsState {
  let no = 1;
  while (s.bills.some((b) => b.no === no)) no++;
  const b = newBill(no);
  return { bills: [...s.bills, b], activeId: b.id };
}

/** Đóng một hóa đơn; đóng cái cuối cùng thì còn lại "Hóa đơn 1" trống. */
export function closeBill(s: BillsState, id: string): BillsState {
  const i = s.bills.findIndex((b) => b.id === id);
  if (i < 0) return s;
  const bills = s.bills.filter((b) => b.id !== id);
  if (bills.length === 0) {
    const b = newBill(1);
    return { bills: [b], activeId: b.id };
  }
  const next = bills[Math.min(i, bills.length - 1)];
  return { bills, activeId: s.activeId === id && next !== undefined ? next.id : s.activeId };
}

/**
 * Đổi hàng: mở một hóa đơn có sẵn khách và khoản trừ tiền trả hàng. Hóa đơn đang đứng còn trống thì dùng luôn; phiếu trả
 * này đã có hóa đơn đang mở thì quay lại đúng hóa đơn đó, không mở cái thứ hai.
 */
export function exchangeBill(s: BillsState, credit: BillCredit, customer: Partial<BillCustomer>): BillsState {
  const had = s.bills.find((b) => b.credit?.returnId === credit.returnId);
  if (had !== undefined) return { ...s, activeId: had.id };
  const active = s.bills.find((b) => b.id === s.activeId);
  const base = active !== undefined && isEmptyBill(active) ? s : openBill(s);
  return {
    ...base,
    bills: base.bills.map((b) =>
      b.id === base.activeId ? { ...b, credit, customer: { ...EMPTY_CUSTOMER, ...customer } } : b,
    ),
  };
}

/** Lưu xong: hóa đơn về trống, giữ số tab và người bán, để bán tiếp. */
export function resetBill(s: BillsState, id: string): BillsState {
  const old = s.bills.find((b) => b.id === id);
  if (old === undefined) return s;
  const fresh = { ...newBill(old.no), sellerId: old.sellerId };
  return {
    bills: s.bills.map((b) => (b.id === id ? fresh : b)),
    activeId: s.activeId === id ? fresh.id : s.activeId,
  };
}

/** Có SĐT, tên, địa chỉ khách: đăng xuất là xóa (wipeUserStorage). */
export const BILLS_STORAGE_KEY = "crm.quay.hoa-don-dang-mo.v1";
const PRINT_KEY = "crm.quay.tu-in";

/** Máy chặn lưu (chế độ riêng tư, đầy bộ nhớ) thì bỏ qua: vẫn bán được, chỉ không nhớ. */
function quiet<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function isBill(v: unknown): v is Bill {
  return (
    isRecord(v) &&
    typeof v.id === "string" &&
    typeof v.no === "number" &&
    Array.isArray(v.lines) &&
    v.lines.every((l) => isRecord(l) && typeof l.variantId === "string" && typeof l.qty === "string") &&
    typeof v.discount === "string" &&
    typeof v.couponText === "string" &&
    typeof v.cash === "string" &&
    isRecord(v.customer) &&
    (v.credit === undefined ||
      (isRecord(v.credit) && typeof v.credit.returnId === "string" && typeof v.credit.amount === "number")) &&
    (v.sending === undefined || (isRecord(v.sending) && typeof v.sending.key === "string" && isRecord(v.sending.body)))
  );
}

export function initialBills(): BillsState {
  const b = newBill(1);
  return { bills: [b], activeId: b.id };
}

/** Đọc các hóa đơn đang mở của đúng người đang đăng nhập; chưa có, dữ liệu hỏng hoặc của người khác thì một hóa đơn trống. */
export function loadBills(userId: string): BillsState {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(BILLS_STORAGE_KEY) ?? "null");
    if (!isRecord(raw) || !Array.isArray(raw.bills)) return initialBills();
    // Hóa đơn của người khác để lại trên máy (hết phiên mà không đăng xuất): bỏ hẳn, không hiện, không gửi lại.
    if (userId === "" || raw.owner !== userId) {
      localStorage.removeItem(BILLS_STORAGE_KEY);
      return initialBills();
    }
    const bills = raw.bills.filter(isBill);
    const first = bills[0];
    if (first === undefined) return initialBills();
    const activeId = bills.some((b) => b.id === raw.activeId) ? String(raw.activeId) : first.id;
    return { bills, activeId };
  } catch {
    return initialBills();
  }
}

export function saveBills(s: BillsState, userId: string): void {
  if (userId === "") return;
  try {
    localStorage.setItem(BILLS_STORAGE_KEY, JSON.stringify({ ...s, owner: userId }));
  } catch {
    // Máy chặn lưu (chế độ riêng tư, đầy bộ nhớ): vẫn bán được, chỉ không giữ qua lần tải lại.
  }
}

/** Công tắc "Tự động in sau khi lưu" nhớ trên máy. */
export const loadAutoPrint = (): boolean => quiet(() => localStorage.getItem(PRINT_KEY)) === "1";
export const saveAutoPrint = (on: boolean): void => {
  quiet(() => {
    localStorage.setItem(PRINT_KEY, on ? "1" : "0");
  });
};
