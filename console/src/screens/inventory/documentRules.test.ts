// Luật của màn Phiếu kho: cộng dòng khi quét, bước số lượng, kiểm dòng, tổng, đổi sang API.
import { describe, expect, it } from "vitest";
import { ApiError, NetworkError } from "../../app/errors";
import {
  addScanned,
  checkLines,
  editShortage,
  fromApiLines,
  hasSupplier,
  insufficientLine,
  sameLines,
  setQuantities,
  stepQty,
  toApiLines,
  totals,
  formatTime,
  type EditLine,
} from "./documentRules";

const A = "0195f3b2-0000-7000-8000-00000000b001";
const B = "0195f3b2-0000-7000-8000-00000000b002";
const line = (variantId: string, qty: string, cost = ""): EditLine => ({ variantId, qty, cost });

describe("addScanned", () => {
  it("mã mới thêm dòng 1 cái; quét lại cùng mã cộng 1", () => {
    let ls = addScanned([], A);
    expect(ls).toEqual([line(A, "1")]);
    ls = addScanned(ls, B);
    ls = addScanned(ls, A);
    expect(ls).toEqual([line(A, "2"), line(B, "1")]);
  });
  it("ô số lượng đang sai dạng: quét lại đặt về 1", () => {
    expect(addScanned([line(A, "abc")], A)).toEqual([line(A, "1")]);
  });
});

describe("addScanned: máy quét gõ liền", () => {
  const scan = (codes: readonly string[]) => codes.reduce((ls: EditLine[], c) => addScanned(ls, c), []);
  it("20 lần cùng mã ra SL 20", () => {
    expect(scan(Array<string>(20).fill(A))).toEqual([line(A, "20")]);
  });
  it("hai mã xen kẽ ra 10 và 10", () => {
    expect(scan(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? A : B)))).toEqual([line(A, "10"), line(B, "10")]);
  });
  it("giá điền sẵn chỉ đặt cho dòng mới, không đè giá đã gõ", () => {
    expect(addScanned([], A, "180.000")).toEqual([line(A, "1", "180.000")]);
    expect(addScanned([line(A, "1", "150.000")], A, "180.000")).toEqual([line(A, "2", "150.000")]);
  });
});

describe("setQuantities: số gõ ở lưới màu, size", () => {
  it("đặt đúng số cho dòng cũ, thêm dòng mới kèm giá, ô để trống thì bỏ dòng", () => {
    const before = [line(A, "2", "150.000"), line(B, "1")];
    expect(
      setQuantities(before, [
        { variantId: A, qty: "5", cost: "180.000" },
        { variantId: B, qty: "", cost: "" },
      ]),
    ).toEqual([line(A, "5", "150.000")]);
    expect(
      setQuantities(
        [],
        [
          { variantId: A, qty: "3", cost: "180.000" },
          { variantId: B, qty: "0", cost: "" },
        ],
      ),
    ).toEqual([line(A, "3", "180.000")]);
  });
});

describe("stepQty", () => {
  it("phiếu thường không xuống dưới 1", () => {
    expect(stepQty([line(A, "1")], A, -1, "export")).toEqual([line(A, "1")]);
    expect(stepQty([line(A, "2")], A, -1, "import")).toEqual([line(A, "1")]);
  });
  it("phiếu điều chỉnh bỏ qua 0: 1 − 1 → −1, −1 + 1 → 1", () => {
    expect(stepQty([line(A, "1")], A, -1, "adjust")).toEqual([line(A, "-1")]);
    expect(stepQty([line(A, "-1")], A, 1, "adjust")).toEqual([line(A, "1")]);
  });
});

describe("checkLines", () => {
  it("số lượng phải là số nguyên dương; điều chỉnh khác 0; giá nhập sai dạng", () => {
    const errs = checkLines([line(A, "0"), line(B, "2", "18.0000")], "import");
    expect(errs[A]).toBe("Số lượng phải từ 1 trở lên");
    expect(errs[B]).toBe("Giá nhập không đúng dạng");
    expect(checkLines([line(A, "-3")], "adjust")).toEqual({});
    expect(checkLines([line(A, "0")], "adjust")[A]).toBe("Số lượng điều chỉnh phải khác 0");
    expect(checkLines([line(A, "1,5")], "export")[A]).toBe("Số lượng phải là số nguyên");
    expect(checkLines([line(A, "1000001")], "export")[A]).toBe("Số lượng tối đa 1.000.000");
  });
});

describe("totals, toApiLines, fromApiLines", () => {
  it("tổng mã, cái, giá nhập chỉ cộng dòng có giá", () => {
    const ls = [line(A, "10", "180.000"), line(B, "5")];
    expect(totals(ls)).toEqual({ skus: 2, units: 15, cost: 1_800_000 });
    expect(totals([line(A, "2")])).toEqual({ skus: 1, units: 2, cost: null });
  });
  it("giá nhập chỉ gửi ở phiếu nhập; đọc lại ra đúng chữ", () => {
    const ls = [line(A, "10", "180.000"), line(B, "5")];
    expect(toApiLines(ls, "import")).toEqual([
      { variantId: A, quantity: 10, unitCost: 180000 },
      { variantId: B, quantity: 5 },
    ]);
    expect(toApiLines(ls, "export")).toEqual([
      { variantId: A, quantity: 10 },
      { variantId: B, quantity: 5 },
    ]);
    const back = fromApiLines([
      { variantId: A, quantity: 10, unitCost: 180000 },
      { variantId: B, quantity: -1 },
    ]);
    expect(back).toEqual([line(A, "10", "180.000"), line(B, "-1")]);
    expect(sameLines(back, [line(A, "10", "180000"), line(B, "-1")])).toBe(true);
    expect(sameLines(back, [line(A, "11", "180.000"), line(B, "-1")])).toBe(false);
  });
});

describe("hasSupplier, formatTime", () => {
  it("chỉ phiếu nhập có nhà cung cấp", () => {
    expect(hasSupplier("import")).toBe(true);
    for (const k of ["export", "damage", "damage_export", "adjust"] as const) expect(hasSupplier(k)).toBe(false);
  });
  it("giờ Việt Nam kiểu 15:10 18/11", () => {
    expect(formatTime("2026-11-18T08:10:00Z")).toBe("15:10 18/11");
  });
});

describe("insufficientLine: xuất quá số có thể bán", () => {
  const lines = [line(A, "2"), line(B, "5")];
  const err = (code: string, details: Record<string, unknown>) => new ApiError({ status: 409, code, details });
  it("chỉ đúng dòng thiếu, kèm số còn (âm cũng giữ nguyên)", () => {
    expect(insufficientLine(err("insufficient_stock", { variantId: B, available: 3 }), lines)).toEqual({
      variantId: B,
      available: 3,
    });
    expect(insufficientLine(err("insufficient_stock", { variantId: A, available: -1 }), lines)).toEqual({
      variantId: A,
      available: -1,
    });
  });
  it("lỗi khác, thân thiếu trường hay mã không có trên phiếu: null", () => {
    expect(insufficientLine(err("version_conflict", { variantId: B, available: 3 }), lines)).toBeNull();
    expect(insufficientLine(err("insufficient_stock", { available: 3 }), lines)).toBeNull();
    expect(insufficientLine(err("insufficient_stock", { variantId: B }), lines)).toBeNull();
    expect(insufficientLine(err("insufficient_stock", { variantId: "khac", available: 3 }), lines)).toBeNull();
    expect(insufficientLine(new NetworkError(), lines)).toBeNull();
    expect(insufficientLine(null, lines)).toBeNull();
  });
});

describe("editShortage: sửa, xóa phiếu làm tồn âm", () => {
  const err = (variantId: string, available: number) =>
    new ApiError({ status: 409, code: "insufficient_stock", details: { variantId, available } });
  it("phiếu nhập 10, đã bán 8, sửa còn 5: thiếu 3", () => {
    expect(editShortage(err(A, 2), [line(A, "10")], [line(A, "5")], "import")).toEqual({
      variantId: A,
      available: 2,
      missing: 3,
      removed: false,
      limit: 8,
    });
  });
  it("bỏ hẳn dòng hay xóa cả phiếu: vẫn chỉ đúng mã đó", () => {
    expect(editShortage(err(B, 2), [line(A, "1"), line(B, "10")], [line(A, "1")], "import")).toEqual({
      variantId: B,
      available: 2,
      missing: 8,
      removed: true,
      limit: 8,
    });
  });
  it("phiếu xuất 5 sửa lên 8 khi còn bán được 2: thiếu 1", () => {
    expect(editShortage(err(A, 2), [line(A, "5")], [line(A, "8")], "export")).toMatchObject({ missing: 1 });
  });
  it("mã mới thêm vào phiếu xuất; lỗi khác ra null", () => {
    expect(editShortage(err(B, 0), [line(A, "1")], [line(A, "1"), line(B, "2")], "export")).toMatchObject({
      variantId: B,
      missing: 2,
    });
    expect(editShortage(new NetworkError(new Error("x")), [line(A, "1")], [], "import")).toBeNull();
  });
});
