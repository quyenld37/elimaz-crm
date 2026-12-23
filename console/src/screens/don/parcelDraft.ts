// Khối lượng, kích thước, tùy chọn giao đã nhập cho một đơn mà chưa gửi hãng. Máy chủ chưa có chỗ lưu các ô này trước khi
// có vận đơn nên giữ trong bộ nhớ của tab: nhập ở form đơn thì tab Gửi vận chuyển và gửi nhiều đơn dùng lại đúng số đó.
// shortcut: tải lại trang là mất, về mặc định của tài khoản hãng; cần giữ lâu hơn thì lưu ở máy chủ.
import type { Order } from "../../api";
import { goodsValue, initialForm, type ParcelForm } from "../shipping/parcelRules";
import { moneyInput } from "../../shared/khung";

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

const drafts = new Map<string, ParcelDraft>();
export const parcelOf = (orderId: string): ParcelDraft => drafts.get(orderId) ?? EMPTY_PARCEL;
export const keepParcel = (orderId: string, d: ParcelDraft) => {
  drafts.set(orderId, d);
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
