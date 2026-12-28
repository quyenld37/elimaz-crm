// Giá chiến dịch ở dòng đơn (Màn 6 bước 3, ADR-56). Chiến dịch của dòng mới là số tính ra từ giá máy chủ vừa trả, không cất
// vào ô nhập; nhân viên sửa giá hay chiết khấu thì dòng thành gõ tay và không tự áp lại.
import type { CampaignPrice, LineCampaign } from "../../api";
import { ApiError } from "../../app/errors";
import { moneyInput } from "../../shared/khung";
import type { FormLine } from "../len-don/orderRules";
import { NO_DISCOUNT, qtyOf, type EditLine } from "./formRules";

const withCampaign = (l: EditLine, campaign: LineCampaign): EditLine => ({
  ...l,
  campaign,
  discount: { text: moneyInput(campaign.unitDiscount * qtyOf(l)), unit: "đ" },
});

/** Các dòng kèm chiến dịch: dòng đã lưu giữ chiến dịch của nó, dòng mới chưa gõ tay theo `prices` (theo mã biến thể). */
export function withCampaigns(lines: readonly EditLine[], prices: ReadonlyMap<string, CampaignPrice>): EditLine[] {
  return lines.map((l) => {
    if (l.itemId !== undefined) return l.campaign === undefined ? l : withCampaign(l, l.campaign);
    const p = prices.get(l.variantId);
    if (l.manual === true || p === undefined || l.discount.text !== "") return l;
    // Giá ở ô tìm đã cũ: máy chủ bán theo giá niêm yết lúc này.
    const now =
      l.price === l.base ? { ...l, price: p.listPrice, base: p.listPrice, priceText: moneyInput(p.listPrice) } : l;
    return p.campaign === undefined || now.price !== p.listPrice ? now : withCampaign(now, p.campaign);
  });
}

/** Dòng `l` (đã qua withCampaigns) sau khi nhân viên sửa ô: đổi giá hay chiết khấu thì bỏ chiến dịch. */
export function patchLine(l: EditLine, patch: Partial<EditLine>): EditLine {
  const price = patch.priceText !== undefined && patch.priceText !== l.priceText;
  const discount =
    patch.discount !== undefined &&
    (patch.discount.text !== l.discount.text || patch.discount.unit !== l.discount.unit);
  if (!price && !discount) {
    // Chiết khấu đang hiện là của chiến dịch: để trống ở dòng gốc, withCampaigns tính lại theo số lượng mới.
    const own =
      l.campaign !== undefined && l.itemId === undefined ? { campaign: undefined, discount: NO_DISCOUNT } : {};
    return { ...l, ...patch, ...(l.campaign === undefined ? {} : { discount: l.discount }), ...own };
  }
  const dropped = l.campaign !== undefined && !discount ? { discount: NO_DISCOUNT } : {};
  return { ...l, ...dropped, ...patch, campaign: undefined, manual: true };
}

/** Dòng đem gửi. Có chiến dịch thì chỉ nêu chiến dịch: máy chủ từ chối khi kèm giá bán hay giảm dòng. */
export const toFormLine = (l: EditLine, lineDiscount: number): FormLine => ({
  ...(l.itemId === undefined ? {} : { itemId: l.itemId }),
  variantId: l.variantId,
  qty: qtyOf(l),
  ...(l.campaign !== undefined
    ? { lineDiscount: 0, campaign: { id: l.campaign.id, unitDiscount: l.campaign.unitDiscount } }
    : { ...(l.price === l.base ? {} : { unitPrice: l.price }), lineDiscount }),
});

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isCampaign = (v: unknown): v is LineCampaign =>
  isObject(v) &&
  typeof v.id === "string" &&
  typeof v.name === "string" &&
  typeof v.percent === "number" &&
  typeof v.unitDiscount === "number" &&
  typeof v.allowCoupon === "boolean";
const isPrice = (v: unknown): v is CampaignPrice =>
  isObject(v) &&
  typeof v.variantId === "string" &&
  typeof v.listPrice === "number" &&
  (v.campaign === undefined || isCampaign(v.campaign));

/** Giá mới trong thân lỗi campaign_changed; lỗi khác → rỗng. */
export function campaignPricesOf(e: unknown): CampaignPrice[] {
  const raw = e instanceof ApiError && e.code === "campaign_changed" ? e.details.campaignPrices : undefined;
  return Array.isArray(raw) ? raw.filter(isPrice) : [];
}

export interface ChangedPrice {
  key: number;
  name: string;
  /** Giá một cái sau giảm: đang hiện, và lúc này. */
  was: number;
  now: number;
}

export function changedPrices(lines: readonly EditLine[], now: readonly CampaignPrice[]): ChangedPrice[] {
  return now.flatMap((p) => {
    const l = lines.find((x) => x.variantId === p.variantId);
    if (l === undefined) return [];
    const was = l.price - (l.campaign?.unitDiscount ?? 0);
    return [{ key: l.key, name: l.name, was, now: p.listPrice - (p.campaign?.unitDiscount ?? 0) }];
  });
}
