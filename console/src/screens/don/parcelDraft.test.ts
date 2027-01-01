import { expect, it } from "vitest";
import {
  EMPTY_PARCEL as RAW,
  badWeight,
  changedDraft,
  draftOf,
  editedParcel,
  keepParcel,
  parcelForm,
  parcelFrom,
  parcelOf,
  serviceProblem,
  withRefuseFee,
} from "./parcelDraft";
import { toParams } from "../shipping/parcelRules";

const EMPTY_PARCEL = withRefuseFee(RAW, 30_000);

const OFF = { ...EMPTY_PARCEL, feeOnRefuse: "" };

it("SPX Hỏa tốc: chặn đơn thu hộ, giao một phần, phí khi từ chối; Tiêu chuẩn thì không", () => {
  expect(serviceProblem("2", 0, OFF)).toBeNull();
  expect(serviceProblem("2", 1, OFF)).toMatch(/không thu hộ/u);
  expect(serviceProblem("2", 0, { ...OFF, partial: true })).toMatch(/giao một phần/u);
  expect(serviceProblem("2", 0, EMPTY_PARCEL)).toMatch(/từ chối/u);
  expect(serviceProblem("1", 500_000, { ...EMPTY_PARCEL, partial: true })).toBeNull();
});

it("khai giá: nhập số thì gửi đúng số đó, để trống thì theo tiền hàng sau giảm", () => {
  const o = { subtotal: 500_000, discountTotal: 50_000 };
  expect(parcelForm(o, EMPTY_PARCEL).declared).toBe("450.000");
  expect(parcelForm(o, { ...EMPTY_PARCEL, declared: "1.000.000" }).declared).toBe("1.000.000");
});

const FULL = {
  weight: "700",
  declared: "1.000.000",
  partial: false,
  pick: "tk1|2",
  feeOnRefuse: "45.000",
  length: "40",
  width: "30",
  height: "20",
};

it("lưu ở máy chủ rồi đọc lại ra đúng các ô đã nhập, kể cả 0đ và ô bỏ trống", () => {
  const blank = { ...EMPTY_PARCEL, feeOnRefuse: "", length: "", width: "", height: "" };
  for (const d of [FULL, RAW, EMPTY_PARCEL, blank]) expect(parcelFrom(draftOf(d))).toEqual(d);
  expect(draftOf(blank)).toEqual({ partialDelivery: false, feeOnRefuse: 0 });
  expect(draftOf(RAW).feeOnRefuse).toBeUndefined();
});

it("giao một phần đang khóa: đơn đã nhớ từ trước đọc ra cũng là không", () => {
  const d = parcelFrom({ ...draftOf(FULL), partialDelivery: true });
  expect(d.partial).toBe(false);
  expect(parcelForm({ subtotal: 1, discountTotal: 0 }, withRefuseFee(d, 0)).partial).toBe("");
});

it("chỉ gửi lựa chọn khi khác bản đã nhớ", () => {
  expect(changedDraft(RAW, undefined)).toBeNull();
  expect(changedDraft(FULL, draftOf(FULL))).toBeNull();
  expect(changedDraft(EMPTY_PARCEL, draftOf(FULL))).toEqual(draftOf(EMPTY_PARCEL));
});

it("phí khi từ chối: chưa đụng tới thì theo mức chung, sửa ô khác vẫn là chưa đụng tới, tắt thì gửi hẳn 0", () => {
  expect(withRefuseFee(RAW, 45_000).feeOnRefuse).toBe("45.000");
  expect(withRefuseFee(RAW, 0).feeOnRefuse).toBe("");
  expect(withRefuseFee({ ...RAW, feeOnRefuse: "" }, 45_000).feeOnRefuse).toBe("");
  const shown = withRefuseFee(RAW, 45_000);
  const heavier = editedParcel(RAW, shown, { ...shown, weight: "500" });
  expect(heavier.feeOnRefuse).toBeNull();
  expect(changedDraft(heavier, undefined)?.feeOnRefuse).toBeUndefined();
  expect(changedDraft(editedParcel(RAW, shown, { ...shown, feeOnRefuse: "" }), undefined)?.feeOnRefuse).toBe(0);
  const o = { subtotal: 500_000, discountTotal: 0 };
  expect(toParams(parcelForm(o, OFF))?.options).toEqual({ feeOnRefuse: 0 });
  expect(toParams(parcelForm(o, EMPTY_PARCEL))?.options).toEqual({ feeOnRefuse: 30_000 });
  for (const feeOnRefuse of ["4.999", "100.001", "abc"])
    expect(toParams(parcelForm(o, { ...OFF, feeOnRefuse }))).toBeNull();
});

it("ô vừa sửa trong tab được giữ, trừ khi máy chủ đã có bản của người khác", () => {
  const other = { ...FULL, weight: "900" };
  expect(parcelOf({ id: "a", shippingDraft: draftOf(FULL) })).toEqual(FULL);
  keepParcel({ id: "a" }, FULL);
  expect(parcelOf({ id: "a" })).toEqual(FULL);
  expect(parcelOf({ id: "a", shippingDraft: draftOf(FULL) })).toEqual(FULL);
  expect(parcelOf({ id: "a", shippingDraft: draftOf(other) })).toEqual(other);
});

it("khối lượng quá mức máy chủ nhận thì báo sai và không gửi; có số 0 đứng đầu vẫn nhớ đúng", () => {
  const of = (weight: string) => ({ ...EMPTY_PARCEL, weight });
  expect(["", "1", "0500", "1000000"].map((w) => badWeight(of(w)))).toEqual([false, false, false, false]);
  expect(["0", "3003000", "1,5", "abc"].map((w) => badWeight(of(w)))).toEqual([true, true, true, true]);
  expect(draftOf(of("0500")).weightGrams).toBe(500);
  expect(draftOf(of("3003000")).weightGrams).toBeUndefined();
});
