// Quy tắc thuần của ô nhập gửi hãng (tách từ SendForm cũ, Task 719). Ô nhập của khối Vận chuyển trước khi gửi (mockup docs/mockups/m3/don-van-chuyen.html trạng thái A, G): cân nặng, khai
// giá (điền sẵn tiền hàng sau giảm, Task 623), cho xem hàng, phí khi khách từ chối, giao một phần (Task 625), ghi chú cho hãng (tài khoản API); mã vận đơn và phí hãng báo (tài khoản nhập
// mã tay, HV16). Cân nặng, khai giá, tùy chọn gửi đúng như lúc so phí (máy chủ so input_hash): đổi sau khi so phí thì
// phải so phí lại.
import type { CarrierOptions, Order } from "../../api";
import { moneyInput, parseMoney } from "../products/editRules";

export interface ParcelForm {
  weight: string;
  declared: string;
  /** "" = theo mặc định của tài khoản; "none" = không cho xem hàng (mã duy nhất các hãng đã nhận). */
  inspection: "" | "none";
  feeOnRefuse: string;
  note: string;
  /** Giao một phần (Task 625): "" = theo tài khoản (không khi có ô tùy chọn khác); allow; deny. */
  partial: "" | "allow" | "deny";
  /** Giao hàng cho hãng (Task 629): "" = theo tài khoản (SPX chưa chọn: hãng tới kho lấy); pickup; dropoff. */
  handover: "" | "pickup" | "dropoff";
}

/** Thân chung của so phí và gửi hãng: trường bỏ trống thì máy chủ dùng mặc định (cài đặt, tài khoản hãng). */
export interface Params {
  weightGrams?: number;
  declaredValue?: number;
  options?: CarrierOptions;
}

export const MAX_WEIGHT = 1_000_000;

/**
 * Giá trị khai mặc định (Task 623): tiền hàng sau giảm = subtotal − discountTotal, không gồm phí ship, không âm — cùng số
 * máy chủ khai khi Tự gửi hãng (`goodsValue` ở fulfillment/auto_dispatch_run.go).
 */
export function goodsValue(o: Order): number {
  return Math.max(o.subtotal - (o.discountTotal ?? 0), 0);
}

/**
 * Ô ban đầu: khai giá = tiền hàng (goodsValue), còn lại trống. Tùy chọn (cho xem, phí khi từ chối, ghi chú) không điền sẵn: máy chủ
 * coi `options` là trọn bộ — có một ô thì bỏ toàn bộ tùy chọn mặc định của tài khoản hãng (bên trả phí, lấy hàng…).
 */
export function initialForm(o: Order): ParcelForm {
  return {
    weight: "",
    declared: moneyInput(goodsValue(o)),
    inspection: "",
    feeOnRefuse: "",
    note: "",
    partial: "",
    handover: "",
  };
}

/** Đọc ô nhập; ô sai dạng → null. Tùy chọn chỉ gửi khi có ô được điền (không thì tùy chọn mặc định của tài khoản). */
export function toParams(f: ParcelForm): Params | null {
  const out: Params = {};
  const w = f.weight.trim();
  if (w !== "") {
    if (!/^\d+$/.test(w) || Number(w) < 1 || Number(w) > MAX_WEIGHT) return null;
    out.weightGrams = Number(w);
  }
  if (f.declared.trim() !== "") {
    const d = parseMoney(f.declared);
    if (d === null) return null;
    out.declaredValue = d;
  }
  const opts: CarrierOptions = {};
  if (f.inspection !== "") opts.inspection = f.inspection;
  if (f.feeOnRefuse.trim() !== "") {
    const v = parseMoney(f.feeOnRefuse);
    if (v === null) return null;
    opts.feeOnRefuse = v;
  }
  if (f.note.trim() !== "") opts.note = f.note.trim();
  if (f.partial !== "") opts.partialDelivery = f.partial;
  if (f.handover === "pickup") opts.pickup = true;
  if (f.handover === "dropoff") opts.dropOff = true;
  if (Object.keys(opts).length > 0) out.options = opts;
  return out;
}

export const paramsKey = (p: Params) => JSON.stringify(p);
