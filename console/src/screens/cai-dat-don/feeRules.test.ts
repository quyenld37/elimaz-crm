// Luật của bảng phí ship báo khách (docs/plan/cai-dat.md, việc 3): ô nào sai, câu Điều kiện, phí gợi ý trên form đơn.
import { describe, expect, it } from "vitest";
import { describeRule, nextFee, validateFeeRule, type FeeDraft } from "./feeRules";

const good: FeeDraft = {
  name: "Đồng giá",
  priority: "1",
  active: true,
  startsOn: "2026-12-01",
  endsOn: "",
  useValue: false,
  valueFrom: "",
  valueTo: "",
  useQty: false,
  qtyFrom: "",
  qtyTo: "",
  useWeight: false,
  weightFrom: "",
  weightTo: "",
  useArea: false,
  provinceCodes: [],
  wardCodes: [],
  feeKind: "fixed",
  fee: "30.000",
};
const errorsOf = (patch: Partial<FeeDraft>) => Object.keys(validateFeeRule({ ...good, ...patch }).errors);

describe("validateFeeRule", () => {
  it("đủ và đúng: thân gửi đi, ô không bật thì null", () => {
    expect(validateFeeRule({ ...good, valueFrom: "999" }).body).toEqual({
      name: "Đồng giá",
      priority: 1,
      active: true,
      startsOn: "2026-12-01",
      endsOn: null,
      valueFrom: null,
      valueTo: null,
      qtyFrom: null,
      qtyTo: null,
      weightFrom: null,
      weightTo: null,
      provinceCodes: [],
      wardCodes: [],
      fee: 30_000,
    });
  });

  it("lỗi đúng ô", () => {
    expect(errorsOf({ name: "  " })).toEqual(["name"]);
    expect(errorsOf({ priority: "0" })).toEqual(["priority"]);
    expect(errorsOf({ priority: "31" })).toEqual(["priority"]);
    expect(errorsOf({ priority: "" })).toEqual(["priority"]);
    expect(errorsOf({ startsOn: "" })).toEqual(["startsOn"]);
    expect(errorsOf({ endsOn: "2026-11-30" })).toEqual(["endsOn"]);
    expect(errorsOf({ endsOn: "2026-12-01" })).toEqual([]);
    expect(errorsOf({ useValue: true, valueFrom: "500.000", valueTo: "200.000" })).toEqual(["value"]);
    expect(errorsOf({ useValue: true, valueFrom: "500.000", valueTo: "500.000" })).toEqual([]);
    expect(errorsOf({ useValue: true })).toEqual(["value"]);
    expect(errorsOf({ useQty: true, qtyFrom: "3", qtyTo: "2" })).toEqual(["qty"]);
    expect(errorsOf({ useQty: true, qtyFrom: "1,5" })).toEqual(["qty"]);
    expect(errorsOf({ useWeight: true, weightFrom: "abc" })).toEqual(["weight"]);
    expect(errorsOf({ useArea: true })).toEqual(["area"]);
    expect(errorsOf({ fee: "" })).toEqual(["fee"]);
    expect(errorsOf({ fee: "-1" })).toEqual(["fee"]);
    expect(errorsOf({ fee: "10.000.001" })).toEqual(["fee"]);
    expect(validateFeeRule({ ...good, fee: "" }).body).toBeNull();
  });

  it("miễn phí thì gửi fee 0, không đòi ô tiền", () => {
    expect(validateFeeRule({ ...good, feeKind: "free", fee: "" }).body?.fee).toBe(0);
  });

  it("điều kiện đang bật mới được gửi", () => {
    const body = validateFeeRule({
      ...good,
      useValue: true,
      valueFrom: "500.000",
      useArea: true,
      provinceCodes: ["T1"],
      wardCodes: ["T0X0"],
    }).body;
    expect(body).toMatchObject({ valueFrom: 500_000, valueTo: null, provinceCodes: ["T1"], wardCodes: ["T0X0"] });
  });
});

describe("describeRule", () => {
  const rule = {
    valueFrom: null,
    valueTo: null,
    qtyFrom: null,
    qtyTo: null,
    weightFrom: null,
    weightTo: null,
    provinceCodes: [],
    wardCodes: [],
  };
  it("nói các điều kiện đã nhập", () => {
    expect(describeRule({ ...rule, valueFrom: 500_000, provinceCodes: ["T0", "T1"] })).toBe("Đơn từ 500.000đ, 2 tỉnh");
    expect(describeRule({ ...rule, valueFrom: 100_000, valueTo: 200_000 })).toBe("Đơn từ 100.000đ đến 200.000đ");
    expect(describeRule({ ...rule, qtyTo: 2, weightFrom: 500, wardCodes: ["a"] })).toBe(
      "Đến 2 sản phẩm, nặng từ 500 g, 1 xã, phường",
    );
  });
  it("không điều kiện → Mọi đơn", () => {
    expect(describeRule(rule)).toBe("Mọi đơn");
  });
});

describe("nextFee", () => {
  const match = { ruleId: "r", ruleName: "Freeship", fee: 0, hasRules: true };
  const none = { ruleId: null, ruleName: "", fee: 0, hasRules: true };
  const empty = { ruleId: null, ruleName: "", fee: 0, hasRules: false };

  it("nhân viên đã gõ tay thì giữ số đang có, không kèm câu nào", () => {
    for (const pick of [match, none, empty]) {
      expect(nextFee({ touched: true, current: "45.000", pick })).toEqual({ fee: "45.000", note: null });
    }
    expect(nextFee({ touched: true, current: "", pick: match }).fee).toBe("");
  });
  it("chưa gõ thì lấy phí của mức khớp", () => {
    expect(nextFee({ touched: false, current: "30.000", pick: { ...match, fee: 25_000 } })).toEqual({
      fee: "25.000",
      note: "Theo mức phí Freeship",
    });
  });
  it("chưa có mức phí nào thì 30.000đ như đang chạy", () => {
    expect(nextFee({ touched: false, current: "0", pick: empty })).toEqual({ fee: "30.000", note: null });
  });
  it("có mức phí nhưng không mức nào khớp thì 0đ kèm câu nhắc", () => {
    expect(nextFee({ touched: false, current: "30.000", pick: none })).toEqual({
      fee: "0",
      note: "Chưa có mức phí nào khớp đơn này",
    });
  });
});
