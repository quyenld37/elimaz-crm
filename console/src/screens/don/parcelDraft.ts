// Khối lượng, kích thước, tùy chọn giao đã nhập cho một đơn mà chưa gửi hãng: lưu theo đơn ở máy chủ (shippingDraft) khi
// bấm Lưu đơn, nên máy khác, người khác mở vẫn thấy. Sửa ở tab Gửi vận chuyển mà chưa gửi thì chỉ giữ trong tab này.
import type { Order, OrderShippingDraft } from "../../api";
import { MAX_WEIGHT, goodsValue, initialForm, type ParcelForm } from "../shipping/parcelRules";
import { moneyInput, parseMoney } from "../../shared/khung";

export type ParcelDraft = Pick<ParcelForm, "weight" | "feeOnRefuse"> & {
  /** Giá trị khai giá; "": khai theo tiền hàng. */
  declared: string;
  /** Giao hàng một phần: đang khóa, parcelFrom luôn trả false. */
  partial: boolean;
  /** Dịch vụ đã chọn ở bảng giá (khóa dòng của quoteRules); "": lấy dòng rẻ nhất. */
  pick: string;
  length: string;
  width: string;
  height: string;
};
/** Ô của đơn chưa điền phí khi khách từ chối; feeOnRefuse null: chưa ai đụng tới, theo mức chung ở Cài đặt. */
export type RawParcel = Omit<ParcelDraft, "feeOnRefuse"> & { feeOnRefuse: string | null };
/** Điền mức chung (0: không thu) vào ô chưa ai đụng tới. */
export const withRefuseFee = (d: RawParcel, fee: number): ParcelDraft => ({
  ...d,
  feeOnRefuse: d.feeOnRefuse ?? (fee === 0 ? "" : moneyInput(fee)),
});
/** Nhân viên vừa sửa bộ đang hiện `shown` thành `next`: không đổi phí khi từ chối thì phí vẫn là chưa đụng tới. */
export const editedParcel = (raw: RawParcel, shown: ParcelDraft, next: ParcelDraft): RawParcel =>
  next.feeOnRefuse === shown.feeOnRefuse ? { ...next, feeOnRefuse: raw.feeOnRefuse } : next;
/** Như Nhanh đang điền sẵn cho shop: hộp 30 x 20 x 10 cm. */
export const EMPTY_PARCEL: RawParcel = {
  weight: "",
  declared: "",
  partial: false,
  pick: "",
  feeOnRefuse: null,
  length: "30",
  width: "20",
  height: "10",
};

const inRange = (text: string, max: number) => /^\d+$/u.test(text) && Number(text) >= 1 && Number(text) <= max;
/** Ô khối lượng gõ sai (trống là đúng: dùng cân mặc định); cùng luật với toParams và máy chủ. */
export const badWeight = (d: ParcelDraft) => d.weight.trim() !== "" && !inRange(d.weight.trim(), MAX_WEIGHT);
/** Số nguyên dương của ô nhập; ô trống hay sai dạng: không có. */
const whole = (name: string, text: string, max: number) =>
  inRange(text.trim(), max) ? { [name]: Number(text.trim()) } : {};
const cash = (name: string, text: string) => {
  const n = text.trim() === "" ? null : parseMoney(text);
  return n === null ? {} : { [name]: n };
};
/** Bộ lưu ở máy chủ; ô trống ↔ trường vắng. Riêng phí khi từ chối: vắng là chưa đụng tới, tắt là 0. */
export function draftOf(d: RawParcel): OrderShippingDraft {
  const [carrierAccountId = "", service = ""] = d.pick.split("|");
  return {
    ...(carrierAccountId === "" ? {} : { carrierAccountId }),
    ...(service === "" ? {} : { service }),
    ...whole("weightGrams", d.weight, MAX_WEIGHT),
    ...whole("lengthCm", d.length, 999),
    ...whole("widthCm", d.width, 999),
    ...whole("heightCm", d.height, 999),
    ...cash("declaredValue", d.declared),
    ...(d.feeOnRefuse === null ? {} : cash("feeOnRefuse", d.feeOnRefuse.trim() || "0")),
    partialDelivery: d.partial,
  };
}
/** Ô nhập từ bộ máy chủ đã nhớ; đơn chưa nhớ: mặc định. */
export function parcelFrom(s: OrderShippingDraft | undefined): RawParcel {
  if (s === undefined) return EMPTY_PARCEL;
  const text = (n: number | undefined) => (n === undefined ? "" : String(n));
  const vnd = (n: number | undefined) => (n === undefined ? "" : moneyInput(n));
  return {
    pick: s.carrierAccountId === undefined ? "" : `${s.carrierAccountId}|${s.service ?? ""}`,
    weight: text(s.weightGrams),
    length: text(s.lengthCm),
    width: text(s.widthCm),
    height: text(s.heightCm),
    declared: vnd(s.declaredValue),
    feeOnRefuse: s.feeOnRefuse === undefined ? null : s.feeOnRefuse === 0 ? "" : moneyInput(s.feeOnRefuse),
    partial: false, // đơn đã nhớ "giao một phần" từ trước cũng gửi như thường
  };
}
const same = (d: RawParcel) => JSON.stringify(draftOf(d));
/** Bộ cần gửi kèm khi lưu đơn; null: đúng như máy chủ đang nhớ. */
export const changedDraft = (d: RawParcel, saved: OrderShippingDraft | undefined): OrderShippingDraft | null =>
  same(d) === same(parcelFrom(saved)) ? null : draftOf(d);

type Remembered = Pick<Order, "id" | "shippingDraft">;
const drafts = new Map<string, { d: RawParcel; base: string }>();
/** Ô vừa sửa trong tab này; máy chủ đã có bản khác (người khác vừa lưu) thì theo máy chủ. */
export function parcelOf(o: Remembered): RawParcel {
  const saved = parcelFrom(o.shippingDraft);
  const own = drafts.get(o.id);
  return own !== undefined && (own.base === same(saved) || same(own.d) === same(saved)) ? own.d : saved;
}
/** `o`: đơn ở bản máy chủ lúc sửa. */
export const keepParcel = (o: Remembered, d: RawParcel) => {
  drafts.set(o.id, { d, base: same(parcelFrom(o.shippingDraft)) });
};

/** Ô gửi hãng của đơn: khai giá theo ô đã nhập (để trống: theo tiền hàng), phí khi từ chối để trống
 * là không thu (gửi 0, vì không gửi thì máy chủ áp mức chung), ghi chú để máy chủ lấy từ đơn. */
export const parcelForm = (o: Pick<Order, "subtotal" | "discountTotal">, d: ParcelDraft): ParcelForm => ({
  ...initialForm(o),
  weight: d.weight,
  partial: d.partial ? "allow" : "",
  feeOnRefuse: d.feeOnRefuse.trim() === "" ? "0" : d.feeOnRefuse,
  declared: d.declared.trim() === "" ? moneyInput(goodsValue(o)) : d.declared,
});

/** Mã dịch vụ Hỏa tốc của SPX (serviceCodeInstant của máy chủ). */
const SPX_INSTANT = "2";
/** Vì sao dịch vụ này không gửi được với tùy chọn đang chọn; đúng các ca máy chủ chặn (checkInstant); null: gửi được. */
export function serviceProblem(service: string | undefined, codAmount: number, d: ParcelDraft): string | null {
  if (service !== SPX_INSTANT) return null;
  if (codAmount > 0) return "SPX Hỏa tốc không thu hộ. Chọn SPX Tiêu chuẩn, hoặc để khách trả trước toàn bộ.";
  if (d.partial || d.feeOnRefuse.trim() !== "")
    return "SPX Hỏa tốc không nhận giao một phần và thu phí khi khách từ chối. Tắt hai mục đó hoặc chọn dịch vụ khác.";
  return null;
}

export interface ParcelSize {
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
}
/** Kích thước gửi hãng: điền đủ cả ba ô, hoặc bỏ trống hết. Sai → null. */
export function sizeOf(d: ParcelDraft): ParcelSize | null {
  const all = [d.length, d.width, d.height].map((x) => x.trim());
  if (all.every((x) => x === "")) return {};
  if (!all.every((x) => /^[1-9]\d{0,2}$/u.test(x))) return null;
  const [lengthCm = 0, widthCm = 0, heightCm = 0] = all.map(Number);
  return { lengthCm, widthCm, heightCm };
}
