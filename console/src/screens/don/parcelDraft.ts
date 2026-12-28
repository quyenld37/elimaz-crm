// Khối lượng, kích thước, tùy chọn giao đã nhập cho một đơn mà chưa gửi hãng: lưu theo đơn ở máy chủ (shippingDraft) khi
// bấm Lưu đơn, nên máy khác, người khác mở vẫn thấy. Sửa ở tab Gửi vận chuyển mà chưa gửi thì chỉ giữ trong tab này.
import type { Order, OrderShippingDraft } from "../../api";
import { MAX_WEIGHT, goodsValue, initialForm, type ParcelForm } from "../shipping/parcelRules";
import { moneyInput, parseMoney } from "../../shared/khung";

export type ParcelDraft = Pick<ParcelForm, "weight" | "feeOnRefuse"> & {
  /** Giá trị khai giá; "": khai theo tiền hàng. */
  declared: string;
  /** Giao hàng một phần. */
  partial: boolean;
  /** Dịch vụ đã chọn ở bảng giá (khóa dòng của quoteRules); "": lấy dòng rẻ nhất. */
  pick: string;
  length: string;
  width: string;
  height: string;
};
/** Như Nhanh đang điền sẵn cho shop: bật thu phí khi khách từ chối, hộp 30 x 20 x 10 cm. */
export const REFUSE_FEE = 30_000;
export const EMPTY_PARCEL: ParcelDraft = {
  weight: "",
  declared: "",
  partial: false,
  pick: "",
  feeOnRefuse: moneyInput(REFUSE_FEE),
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
/** Bộ lưu ở máy chủ; ô trống ↔ trường vắng. */
export function draftOf(d: ParcelDraft): OrderShippingDraft {
  const [carrierAccountId = "", service = ""] = d.pick.split("|");
  return {
    ...(carrierAccountId === "" ? {} : { carrierAccountId }),
    ...(service === "" ? {} : { service }),
    ...whole("weightGrams", d.weight, MAX_WEIGHT),
    ...whole("lengthCm", d.length, 999),
    ...whole("widthCm", d.width, 999),
    ...whole("heightCm", d.height, 999),
    ...cash("declaredValue", d.declared),
    ...cash("feeOnRefuse", d.feeOnRefuse),
    partialDelivery: d.partial,
  };
}
/** Ô nhập từ bộ máy chủ đã nhớ; đơn chưa nhớ: mặc định. */
export function parcelFrom(s: OrderShippingDraft | undefined): ParcelDraft {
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
    feeOnRefuse: vnd(s.feeOnRefuse),
    partial: s.partialDelivery,
  };
}
const same = (d: ParcelDraft) => JSON.stringify(draftOf(d));
/** Bộ cần gửi kèm khi lưu đơn; null: đúng như máy chủ đang nhớ. */
export const changedDraft = (d: ParcelDraft, saved: OrderShippingDraft | undefined): OrderShippingDraft | null =>
  same(d) === same(parcelFrom(saved)) ? null : draftOf(d);

type Remembered = Pick<Order, "id" | "shippingDraft">;
const drafts = new Map<string, { d: ParcelDraft; base: string }>();
/** Ô vừa sửa trong tab này; máy chủ đã có bản khác (người khác vừa lưu) thì theo máy chủ. */
export function parcelOf(o: Remembered): ParcelDraft {
  const saved = parcelFrom(o.shippingDraft);
  const own = drafts.get(o.id);
  return own !== undefined && (own.base === same(saved) || same(own.d) === same(saved)) ? own.d : saved;
}
/** `o`: đơn ở bản máy chủ lúc sửa. */
export const keepParcel = (o: Remembered, d: ParcelDraft) => {
  drafts.set(o.id, { d, base: same(parcelFrom(o.shippingDraft)) });
};

/** Ô gửi hãng của đơn: khai giá theo ô đã nhập (để trống: theo tiền hàng), ghi chú để máy chủ lấy từ đơn. */
export const parcelForm = (o: Pick<Order, "subtotal" | "discountTotal">, d: ParcelDraft): ParcelForm => ({
  ...initialForm(o),
  weight: d.weight,
  partial: d.partial ? "allow" : "",
  feeOnRefuse: d.feeOnRefuse,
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
