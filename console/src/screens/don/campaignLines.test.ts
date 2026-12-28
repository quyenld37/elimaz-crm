// Dòng đơn có chiến dịch (Màn 6 bước 3): thân gửi, mất dấu khi sửa tay, giá mới khi máy chủ báo campaign_changed.
import { describe, expect, it } from "vitest";
import type { CampaignPrice, LineCampaign, Order } from "../../api";
import { ApiError } from "../../app/errors";
import { buildRequest, buildUpdate, type FormState } from "../len-don/orderRules";
import { campaignPricesOf, changedPrices, patchLine, toFormLine, withCampaigns } from "./campaignLines";
import { copyDraft, formMoney, NO_DISCOUNT, type EditLine } from "./formRules";

const camp = (over: Partial<LineCampaign> = {}): LineCampaign => ({
  id: "c1",
  name: "Xả hàng",
  percent: 20,
  unitDiscount: 40_000,
  allowCoupon: true,
  ...over,
});
const line = (over: Partial<EditLine> = {}): EditLine => ({
  key: 1,
  variantId: "a",
  sku: "A",
  name: "Áo",
  thumb: undefined,
  price: 200_000,
  base: 200_000,
  priceText: "200.000",
  qty: "2",
  discount: NO_DISCOUNT,
  ...over,
});
const prices = (...ps: CampaignPrice[]) => new Map(ps.map((p) => [p.variantId, p]));
const running = prices({ variantId: "a", listPrice: 200_000, campaign: camp() });
const one = (l: EditLine, ps = running) => {
  const [x] = withCampaigns([l], ps);
  if (x === undefined) throw new Error("mất dòng");
  return x;
};
const sent = (l: EditLine) => toFormLine(l, formMoney([l], NO_DISCOUNT, 0, "").lineDiscount.get(l.key) ?? 0);
const form = {
  customer: null,
  address: { phone: "", name: "", line: "", provinceCode: "", wardCode: "" },
  phoneIsCustomers: true,
  orderDiscount: 0,
  couponCode: "",
  shippingFee: 0,
  trafficSourceId: "",
  carrierNote: "",
} as FormState;

describe("dòng mới", () => {
  it("có chiến dịch: giảm nhân theo số lượng, thân gửi chỉ có campaign", () => {
    const l = one(line());
    expect(l.discount.text).toBe("80.000");
    expect(sent(l)).toEqual({
      variantId: "a",
      qty: 2,
      lineDiscount: 0,
      campaign: { id: "c1", unitDiscount: 40_000 },
    });
    expect(one(line({ qty: "3" })).discount.text).toBe("120.000");
  });
  it("không có chiến dịch, hay giá, giảm đã gõ tay: gửi như cũ", () => {
    expect(sent(one(line(), prices({ variantId: "a", listPrice: 200_000 })))).toEqual({
      variantId: "a",
      qty: 2,
      lineDiscount: 0,
    });
    const own = one(line({ discount: { text: "10.000", unit: "đ" } }));
    expect(own.campaign).toBeUndefined();
    expect(sent(own)).toMatchObject({ lineDiscount: 10_000 });
    expect(one(line({ price: 150_000 })).campaign).toBeUndefined();
  });
  it("giá niêm yết vừa đổi: dòng chưa sửa tay lấy giá mới", () => {
    const l = one(line(), prices({ variantId: "a", listPrice: 210_000, campaign: camp({ unitDiscount: 42_000 }) }));
    expect([l.price, l.base, l.priceText, l.discount.text]).toEqual([210_000, 210_000, "210.000", "84.000"]);
  });
});

describe("sửa tay", () => {
  it("sửa giá: mất chiến dịch và phần giảm của nó, không tự áp lại", () => {
    const l = one(patchLine(one(line()), { priceText: "150.000", price: 150_000 }));
    expect([l.campaign, l.discount.text]).toEqual([undefined, ""]);
    expect(sent(l)).toEqual({ variantId: "a", qty: 2, unitPrice: 150_000, lineDiscount: 0 });
  });
  it("sửa chiết khấu: mất chiến dịch, giữ số vừa gõ", () => {
    const l = one(patchLine(one(line()), { discount: { text: "50.000", unit: "đ" } }));
    expect(sent(l)).toEqual({ variantId: "a", qty: 2, lineDiscount: 50_000 });
  });
  it("rời ô mà không đổi gì, hay đổi số lượng: giữ chiến dịch", () => {
    const l = one(line());
    expect(one(patchLine(l, { priceText: "200.000", price: 200_000 })).campaign?.id).toBe("c1");
    expect(one(patchLine(l, { discount: { text: "80.000", unit: "đ" } })).campaign?.id).toBe("c1");
    expect(one(patchLine(l, { qty: "5" })).discount.text).toBe("200.000");
  });
});

describe("đơn đang sửa", () => {
  const item = {
    id: "i1",
    variantId: "a",
    sku: "A",
    name: "Áo",
    qty: 2,
    unitPrice: 200_000,
    lineDiscount: 80_000,
    campaign: camp(),
  };
  const order = { id: "o", version: 3, shippingFee: 0, items: [item] } as unknown as Order;
  const saved = line({ itemId: "i1", campaign: camp(), discount: { text: "80.000", unit: "đ" } });
  const scope = { lines: true } as Parameters<typeof buildUpdate>[2];
  const state = (l: EditLine) => ({ ...form, lines: [sent(l)] });
  it("không đổi gì thì không gửi dòng; đổi số lượng gửi lại đúng chiến dịch đã lưu dù chiến dịch đã hết", () => {
    expect(buildUpdate(state(one(saved, prices())), order, scope)).toBeNull();
    expect(buildUpdate(state(one({ ...saved, qty: "3" }, prices())), order, scope)?.lines).toEqual([
      { itemId: "i1", variantId: "a", qty: 3, campaign: { id: "c1", unitDiscount: 40_000 } },
    ]);
  });
  it("dòng cũ không có chiến dịch thì không tự áp", () => {
    expect(one(line({ itemId: "i1" })).campaign).toBeUndefined();
  });
  it("sao chép: bỏ phần giảm chiến dịch cũ để hỏi giá lúc này, không báo là thiếu quyền", () => {
    const d = copyDraft({ ...order, code: "DH1", customerId: "c" }, { discount: false, price: true });
    expect([d.lines[0]?.discount.text, d.lines[0]?.campaign, d.notice]).toEqual(["", undefined, ""]);
    const l = d.lines[0];
    if (l === undefined) throw new Error("mất dòng");
    expect(sent(one(l))).toEqual({
      variantId: "a",
      qty: 2,
      lineDiscount: 0,
      campaign: { id: "c1", unitDiscount: 40_000 },
    });
  });
});

it("tạo đơn: campaign nằm trong thân gửi, không kèm lineDiscount", () => {
  const body = buildRequest({ ...form, lines: [sent(one(line()))] }, "new");
  expect(body.items).toEqual([{ variantId: "a", qty: 2, campaign: { id: "c1", unitDiscount: 40_000 } }]);
});

it("mã giảm giá không tính trên dòng của chiến dịch cấm mã, sau khi chia giảm cả đơn", () => {
  const blocked = one(
    line({ qty: "1" }),
    prices({ variantId: "a", listPrice: 200_000, campaign: camp({ allowCoupon: false }) }),
  );
  const other = line({ key: 2, variantId: "b", qty: "1", price: 100_000, base: 100_000, priceText: "100.000" });
  expect(formMoney([blocked, other], { text: "26.000", unit: "đ" }, 0, "").couponBase).toBe(90_000);
  expect(formMoney([one(line({ qty: "1" })), other], { text: "26.000", unit: "đ" }, 0, "").couponBase).toBe(234_000);
});

it("campaign_changed: đọc giá mới trong thân lỗi, nêu giá cũ và mới của đúng dòng", () => {
  const e = new ApiError({
    status: 409,
    code: "campaign_changed",
    details: { campaignPrices: [{ variantId: "a", listPrice: 200_000 }, { variantId: 5 }] },
  });
  const now = campaignPricesOf(e);
  expect(now).toEqual([{ variantId: "a", listPrice: 200_000 }]);
  expect(changedPrices([one(line())], now)).toEqual([{ key: 1, name: "Áo", was: 160_000, now: 200_000 }]);
  expect(campaignPricesOf(new Error("khác"))).toEqual([]);
});
