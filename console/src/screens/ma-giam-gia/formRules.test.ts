import { describe, expect, it } from "vitest";
import type { ProgramDetail } from "./programApi";
import {
  EMPTY_FORM,
  draftOf,
  editableFields,
  endOfDayVN,
  formErrors,
  parseCodes,
  parsePercent,
  previewLines,
  startOfDayVN,
  toPatch,
  toRequest,
  type FormDraft,
} from "./formRules";

const F: FormDraft = {
  ...EMPTY_FORM,
  name: "Tết 2027",
  from: "2026-12-25",
  to: "2026-12-31",
  quantity: "100",
  value: "50.000",
};
const PERCENT: Partial<FormDraft> = { kind: "percent", value: "10", maxDiscount: "50.000" };

describe("parseCodes", () => {
  it("bỏ dòng trống và khoảng trắng hai đầu", () => {
    expect(parseCodes("  TET50 \n\n PN2010\n")).toEqual({ codes: ["TET50", "PN2010"], error: null });
  });
  it("trùng không phân biệt hoa thường: nêu mã trùng", () => {
    expect(parseCodes("TET50\ntet50").error).toContain("tet50");
  });
  it("sai dạng: nêu số dòng, tính cả dòng trống", () => {
    expect(parseCodes("TET50\n\nTẾT 1").error).toContain("Dòng 3");
    expect(parseCodes("AB").error).toContain("Dòng 1");
  });
  it("10.000 mã được, 10.001 thì lỗi", () => {
    const n = (k: number) => Array.from({ length: k }, (_, i) => `MA${String(i)}X`).join("\n");
    expect(parseCodes(n(10_000)).error).toBeNull();
    expect(parseCodes(n(10_001)).error).toContain("10.000");
  });
});

describe("toRequest", () => {
  it("một mã: tạo mã lẻ", () => {
    const r = toRequest({ ...F, mode: "typed", codes: "TET50", maxUses: "100" });
    expect(r.kind).toBe("coupon");
    expect(r.body).toMatchObject({ code: "TET50", maxUses: 100, discountKind: "fixed", value: 50_000 });
  });
  it("từ hai mã: tạo đợt có danh sách mã", () => {
    const r = toRequest({ ...F, mode: "typed", codes: "TET50\nTET60" });
    expect(r.kind).toBe("batch");
    expect(r.body).toMatchObject({ name: "Tết 2027", codes: ["TET50", "TET60"], template: { maxUses: 1 } });
    expect(r.body).not.toHaveProperty("quantity");
  });
  it("ngẫu nhiên: tạo đợt có số lượng, tiền tố viết hoa", () => {
    const r = toRequest({ ...F, prefix: "tet" });
    expect(r.kind).toBe("batch");
    expect(r.body).toMatchObject({ quantity: 100, prefix: "TET" });
    expect(r.body).not.toHaveProperty("codes");
  });
  it("không bao giờ gửi giới hạn theo khách", () => {
    for (const d of [F, { ...F, mode: "typed" as const, codes: "TET50" }]) {
      expect(JSON.stringify(toRequest(d))).not.toContain("perCustomerLimit");
    }
  });
  it("phần trăm gửi theo phần vạn; tiền mặt thì bỏ mức tối đa còn sót", () => {
    expect(toRequest({ ...F, ...PERCENT }).body).toMatchObject({ template: { value: 1000, maxDiscount: 50_000 } });
    expect(JSON.stringify(toRequest({ ...F, maxDiscount: "50.000" }))).not.toContain("maxDiscount");
  });
});

describe("ngày", () => {
  it("mã dùng được lúc 23:59:59 giờ Việt Nam của ngày cuối, hết lúc 0 giờ hôm sau", () => {
    const end = Date.parse(endOfDayVN("2026-12-31"));
    expect(Date.parse("2026-12-31T23:59:59+07:00")).toBeLessThan(end);
    expect(Date.parse("2027-01-01T00:00:00+07:00")).toBe(end);
  });
  it("bắt đầu từ 0 giờ giờ Việt Nam", () => {
    expect(Date.parse(startOfDayVN("2026-12-25"))).toBe(Date.parse("2026-12-25T00:00:00+07:00"));
  });
});

describe("previewLines", () => {
  it("10% tối đa 50.000đ: đơn to hơn vẫn chỉ giảm 50.000đ", () => {
    const d = { ...F, ...PERCENT };
    expect(previewLines(d)).toEqual(["Đơn 500.000đ được giảm 50.000đ", "Đơn 1.000.000đ được giảm 50.000đ"]);
  });
  it("giảm 100.000đ cho đơn 80.000đ: chỉ giảm 80.000đ", () => {
    expect(previewLines({ ...F, value: "100.000" })).toContain("Đơn 80.000đ được giảm 80.000đ");
  });
  it("có đơn tối thiểu: nói rõ đơn thấp hơn không được giảm", () => {
    expect(previewLines({ ...F, minSubtotal: "300.000" })[0]).toBe("Đơn dưới 300.000đ không được giảm");
    expect(previewLines({ ...F, minSubtotal: "800.000" })).toContain("Đơn 800.000đ được giảm 50.000đ");
  });
  it("chưa nhập giá trị: chưa có câu nào", () => {
    expect(previewLines({ ...F, value: "" })).toEqual([]);
  });
});

const DETAIL: ProgramDetail = {
  kind: "batch",
  id: "b1",
  name: "Tết 2027",
  prefix: "TET",
  codeLength: 12,
  purpose: "manual",
  quantity: 100,
  usedCount: 3,
  givenCount: 0,
  discountKind: "percent",
  value: 1250,
  maxDiscount: 50_000,
  minSubtotal: 300_000,
  validFrom: "2026-12-24T17:00:00Z",
  validTo: "2026-12-31T17:00:00Z",
  status: "active",
  state: "running",
  nearlyUsedUp: false,
  maxUses: 1,
  version: 4,
  createdAt: "2026-12-01T03:00:00Z",
  remainingUses: 97,
  revenue: 0,
  lockedAfterUse: true,
};

describe("sửa", () => {
  it("đã có người dùng: đúng bốn ô", () => {
    expect([...editableFields(DETAIL)].sort()).toEqual(["active", "maxUses", "name", "to"]);
    expect(editableFields({ ...DETAIL, lockedAfterUse: false }).has("value")).toBe(true);
    expect(editableFields({ ...DETAIL, lockedAfterUse: false }).has("quantity")).toBe(false);
  });
  it("mở form rồi lưu ngay: không có gì để gửi", () => {
    expect(toPatch(DETAIL, draftOf(DETAIL))).toEqual({});
  });
  it("chỉ gửi ô đã đổi", () => {
    const d = draftOf(DETAIL);
    expect(toPatch(DETAIL, { ...d, to: "2027-01-05", active: false })).toEqual({
      validTo: "2027-01-05T17:00:00.000Z",
      status: "disabled",
    });
  });
  it("đã có người dùng: ô khóa bị đổi cũng không gửi", () => {
    expect(toPatch(DETAIL, { ...draftOf(DETAIL), value: "50" })).toEqual({});
  });
  it("đổi phần trăm sang tiền mặt: bỏ mức tối đa", () => {
    const free = { ...DETAIL, lockedAfterUse: false };
    expect(toPatch(free, { ...draftOf(free), kind: "fixed", value: "50.000" })).toEqual({
      discountKind: "fixed",
      value: 50_000,
      maxDiscount: null,
    });
  });
});

describe("formErrors", () => {
  it("đủ ô thì không lỗi", () => {
    expect(formErrors(F)).toEqual({});
    expect(formErrors({ ...F, ...PERCENT })).toEqual({});
  });
  it("phần trăm ngoài 1 đến 100", () => {
    for (const value of ["0", "0,5", "101", "abc", ""]) {
      expect(formErrors({ ...F, kind: "percent", value })).toHaveProperty("value");
    }
    expect(parsePercent("12,5")).toBe(1250);
  });
  it("ngày cuối trước ngày đầu", () => {
    expect(formErrors({ ...F, to: "2026-12-24" })).toHaveProperty("to");
    expect(formErrors({ ...F, to: "2026-12-25" })).toEqual({});
  });
  it("số lượng 0 và 20.001, số lần 0", () => {
    expect(formErrors({ ...F, quantity: "0" })).toHaveProperty("quantity");
    expect(formErrors({ ...F, quantity: "20.001" })).toHaveProperty("quantity");
    expect(formErrors({ ...F, quantity: "20.000" })).toEqual({});
    expect(formErrors({ ...F, maxUses: "0" })).toHaveProperty("maxUses");
  });
  it("tự nhập mã thì không đòi số lượng; ngẫu nhiên thì không đòi mã", () => {
    expect(formErrors({ ...F, mode: "typed", codes: "", quantity: "" })).toHaveProperty("codes");
    expect(formErrors({ ...F, mode: "typed", codes: "TET50", quantity: "" })).toEqual({});
  });
  it("sửa: số lần sử dụng của mã lẻ không dưới số đã dùng", () => {
    const one: ProgramDetail = { ...DETAIL, kind: "coupon", code: "TET", quantity: 1, usedCount: 5, maxUses: 10 };
    expect(formErrors({ ...draftOf(one), maxUses: "4" }, one)).toHaveProperty("maxUses");
    expect(formErrors({ ...draftOf(one), maxUses: "5" }, one)).toEqual({});
  });
});
