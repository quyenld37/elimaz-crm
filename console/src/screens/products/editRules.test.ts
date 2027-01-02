// Luật của biểu mẫu sửa mẫu: lưới màu × size, gợi ý
// SKU, đọc giá, kiểm ô, các bước lưu theo version.
import { describe, expect, it } from "vitest";
import type { Product, ProductClassification, Variant } from "../../api";
import { editBlocks, newBlock } from "./articleRules";
import {
  addOption,
  applyOrder,
  bulkSet,
  colorGroups,
  marginPct,
  missingCostCount,
  moveInGroup,
  applyProduct,
  applyVariant,
  canRemoveOption,
  changeSummary,
  createBody,
  draftFromProduct,
  emptyDraft,
  moveRow,
  orderIds,
  removeOption,
  removeRow,
  savePlan,
  setCode,
  setRow,
  suggestSku,
  validate,
  type Draft,
  TEXT_BAD_MEASURE,
} from "./editRules";
import { parseMoney } from "../../shared/khung";

const PID = "0195f3b2-0000-7000-8000-000000000001";

function variant(i: number, color: string, size: string, extra: Partial<Variant> = {}): Variant {
  return {
    id: `0195f3b2-0000-7000-8000-0000000000${String(i).padStart(2, "0")}`,
    productId: PID,
    sku: `DAM0123-${String(i)}`,
    barcode: `20000000000${String(i).padStart(2, "0")}`,
    color,
    size,
    price: 350000,
    costPrice: 180000,
    status: "active",
    version: 1,
    ...extra,
  };
}

function product(variants: Variant[], extra: Partial<Product> = {}): Product {
  return {
    id: PID,
    code: "DAM0123",
    name: "Đầm suông",
    description: "Mô tả",
    article: [],
    articleHtml: "",
    status: "active",
    version: 7,
    unit: "Chiếc",
    barcode: "",
    createdAt: "2026-12-01T00:00:00Z",
    variants,
    images: [],
    ...extra,
  };
}

const CLS: ProductClassification = { productId: PID, version: 7, attributeValueIds: [], tagIds: [] };

function newDraft(): Draft {
  let d = setCode(emptyDraft(), "DAM0123");
  d = { ...d, name: "Đầm suông" };
  for (const c of ["Đen", "Be"]) d = addOption(d, "color", c);
  for (const s of ["S", "M", "L"]) d = addOption(d, "size", s);
  return d;
}

describe("suggestSku", () => {
  it("bỏ dấu, viết hoa, nối bằng gạch", () => {
    expect(suggestSku("dam0123", "Đen", "S")).toBe("DAM0123-DEN-S");
    expect(suggestSku("DAM0123", "Xanh rêu", "XL")).toBe("DAM0123-XANHREU-XL");
    expect(suggestSku("", "Be", "M")).toBe("BE-M");
  });
  it("không quá 64 ký tự", () => {
    expect(suggestSku("A".repeat(60), "Đỏ đô", "M").length).toBeLessThanOrEqual(64);
  });
});

describe("mã vạch, thương hiệu, nhà cung cấp, giá sỉ", () => {
  const p = product([], { barcode: "2000000029245", brandId: "b1", supplierId: "s1", wholesalePrice: 120_000 });
  const base = draftFromProduct(p, CLS);

  it("tạo: chỉ gửi ô có giá trị", () => {
    const empty = createBody(newDraft());
    for (const k of ["barcode", "brandId", "supplierId", "wholesalePrice"]) expect(empty).not.toHaveProperty(k);
    expect(
      createBody({ ...newDraft(), barcode: " 2000 ", brandId: "b1", supplierId: "s1", wholesale: "120.000" }),
    ).toMatchObject({ barcode: "2000", brandId: "b1", supplierId: "s1", wholesalePrice: 120_000 });
  });

  it("sửa: chỉ gửi ô đổi; bỏ thì gửi null, mã vạch gửi rỗng", () => {
    expect(savePlan(base, { ...base, wholesale: "120000", barcode: " 2000000029245 " })).toEqual([]);
    expect(savePlan(base, { ...base, brandId: "b2" })).toEqual([{ kind: "product", body: { brandId: "b2" } }]);
    const cleared = savePlan(base, { ...base, barcode: "", brandId: "", supplierId: "", wholesale: "" });
    expect(cleared).toEqual([
      { kind: "product", body: { barcode: "", brandId: null, supplierId: null, wholesalePrice: null } },
    ]);
    expect(changeSummary(cleared).text).toBe("mã vạch, thương hiệu, nhà cung cấp, giá sỉ");
  });

  it("máy chủ không trả giá sỉ (thiếu quyền): lưu ô khác không gửi giá sỉ", () => {
    const hidden = draftFromProduct(product([]), CLS);
    expect(savePlan(hidden, { ...hidden, name: "Tên mới" })).toEqual([{ kind: "product", body: { name: "Tên mới" } }]);
  });

  it("lưu xong thì hết thay đổi", () => {
    const edit = { ...base, brandId: "" };
    const next = applyProduct({ base, edit }, { ...p, brandId: undefined, version: 8 });
    expect(savePlan(next.base, next.edit)).toEqual([]);
  });

  it("mã vạch, giá sỉ sai dạng thì báo lỗi", () => {
    const { fields } = validate({ ...base, barcode: "a b", wholesale: "12,5" }, "edit");
    expect(fields).toMatchObject({ barcode: "Mã vạch 4–32 ký tự chữ không dấu, số", wholesale: "Giá không hợp lệ" });
  });
});

describe("parseMoney", () => {
  it("nhận 350.000, 350000, 350 000, 0", () => {
    expect(parseMoney("350.000")).toBe(350000);
    expect(parseMoney(" 350000 ")).toBe(350000);
    expect(parseMoney("350 000")).toBe(350000);
    expect(parseMoney("1.250.000đ")).toBe(1250000);
    expect(parseMoney("0")).toBe(0);
  });
  it("từ chối chữ, số lẻ, nhóm sai, rỗng, quá lớn", () => {
    for (const s of ["", "abc", "350,5", "3.50", "-1", "1.2345", "99999999999999999"]) expect(parseMoney(s)).toBeNull();
  });
});

describe("lưới màu × size", () => {
  it("2 màu × 3 size → 6 dòng mới theo thứ tự màu rồi size, SKU gợi ý", () => {
    const d = newDraft();
    expect(d.rows.map((r) => `${r.color}·${r.size}`)).toEqual(["Đen·S", "Đen·M", "Đen·L", "Be·S", "Be·M", "Be·L"]);
    expect(d.rows[0]?.sku).toBe("DAM0123-DEN-S");
    expect(d.rows.every((r) => r.id === undefined)).toBe(true);
  });
  it("màu trùng (khác hoa thường, thừa khoảng trắng) hay rỗng thì bỏ qua", () => {
    const d = addOption(addOption(newDraft(), "color", " đen "), "color", "  ");
    expect(d.colors).toEqual(["Đen", "Be"]);
    expect(d.rows.length).toBe(6);
  });
  it("đổi mã mẫu → SKU gợi ý của dòng chưa sửa tay đổi theo; dòng đã sửa tay giữ nguyên", () => {
    let d = newDraft();
    d = setRow(d, d.rows[0]?.key ?? "", { sku: "TU-DAT" });
    d = setCode(d, "VAY01");
    expect(d.rows[0]?.sku).toBe("TU-DAT");
    expect(d.rows[1]?.sku).toBe("VAY01-DEN-M");
  });
  it("bỏ màu chỉ bỏ dòng chưa lưu; màu có biến thể đã lưu thì không bỏ được", () => {
    const base = draftFromProduct(product([variant(1, "Đen", "S")]), CLS);
    let d = addOption(base, "color", "Be");
    expect(d.rows.length).toBe(2);
    expect(canRemoveOption(d, "color", "Đen")).toBe(false);
    expect(canRemoveOption(d, "color", "Be")).toBe(true);
    expect(removeOption(d, "color", "Đen")).toBe(d);
    d = removeOption(d, "color", "Be");
    expect(d.colors).toEqual(["Đen"]);
    expect(d.rows.length).toBe(1);
  });
  it("mẫu đã lưu: màu, size theo thứ tự xuất hiện; dòng giữ thứ tự của máy chủ (Task 513); giá hiện 350.000", () => {
    const d = draftFromProduct(
      product([variant(1, "Be", "M"), variant(2, "Đen", "S"), variant(3, "Be", "S", { costPrice: undefined })]),
      CLS,
    );
    expect(d.colors).toEqual(["Be", "Đen"]);
    expect(d.sizes).toEqual(["M", "S"]);
    expect(d.rows.map((r) => `${r.color}·${r.size}`)).toEqual(["Be·M", "Đen·S", "Be·S"]);
    expect(d.rows[0]?.price).toBe("350.000");
    expect(d.rows[2]?.costPrice).toBe("");
  });
  it("version của bản nháp là version nhỏ hơn của mẫu và phân loại (đọc lệch thì lưu báo xung đột, không đè)", () => {
    expect(draftFromProduct(product([]), { ...CLS, version: 9 }).version).toBe(7);
    expect(draftFromProduct(product([], { version: 10 }), { ...CLS, version: 8 }).version).toBe(8);
  });
});

describe("validate", () => {
  it("bản đủ không lỗi", () => {
    let d = newDraft();
    for (const r of d.rows) d = setRow(d, r.key, { price: "350.000", costPrice: "200.000" });
    expect(validate(d, "create").ok).toBe(true);
  });
  it("biến thể mới thiếu giá nhập → lỗi; biến thể đã lưu chưa có giá nhập vẫn lưu được", () => {
    let d = newDraft();
    for (const r of d.rows) d = setRow(d, r.key, { price: "350.000" });
    expect(validate(d, "create").rows[d.rows[0]?.key ?? ""]?.costPrice).toBe("Nhập giá nhập");
    const saved = draftFromProduct(product([variant(1, "Đen", "S", { costPrice: undefined })]), CLS);
    expect(validate(saved, "edit").ok).toBe(true);
  });
  it("thiếu mã, tên, giá; SKU sai dạng; SKU trùng trong bảng (không phân biệt hoa thường); barcode sai dạng", () => {
    let d = { ...newDraft(), code: "", name: " " };
    const [a, b, c] = d.rows.map((r) => r.key);
    d = setRow(d, a ?? "", { sku: "dup", price: "1.000" });
    d = setRow(d, b ?? "", { sku: "DUP", price: "abc", barcode: "x" });
    d = setRow(d, c ?? "", { sku: "có dấu", price: "1000" });
    const v = validate(d, "create");
    expect(v.ok).toBe(false);
    expect(v.fields.code).toBeDefined();
    expect(v.fields.name).toBeDefined();
    expect(v.rows[a ?? ""]?.sku).toBe("Trùng mã với dòng khác");
    expect(v.rows[b ?? ""]?.sku).toBe("Trùng mã với dòng khác");
    expect(v.rows[b ?? ""]?.price).toBe("Giá không hợp lệ");
    expect(v.rows[b ?? ""]?.barcode).toBeDefined();
    expect(v.rows[c ?? ""]?.sku).toBeDefined();
  });
  it("sửa mẫu: không kiểm mã mẫu (không đổi được)", () => {
    const d = draftFromProduct(product([variant(1, "Đen", "S")], { code: "" }), CLS);
    expect(validate(d, "edit").ok).toBe(true);
  });
  it("mô tả quá 1.000 ký tự, tên quá 200 ký tự", () => {
    const d = { ...newDraft(), name: "x".repeat(201), description: "y".repeat(1001) };
    const v = validate(d, "create");
    expect(v.fields.name).toBeDefined();
    expect(v.fields.description).toBeDefined();
  });
});

describe("createBody", () => {
  it("một yêu cầu kèm mọi biến thể; barcode, giá nhập trống thì không gửi", () => {
    let d = newDraft();
    for (const r of d.rows) d = setRow(d, r.key, { price: "350.000" });
    d = setRow(d, d.rows[0]?.key ?? "", { barcode: "2000000000015", costPrice: "180.000" });
    const b = createBody(d);
    expect(b.code).toBe("DAM0123");
    expect(b.status).toBe("draft");
    expect(b.variants.length).toBe(6);
    expect(b.variants[0]).toEqual({
      sku: "DAM0123-DEN-S",
      barcode: "2000000000015",
      color: "Đen",
      size: "S",
      price: 350000,
      costPrice: 180000,
    });
    expect(b.variants[1]).toEqual({ sku: "DAM0123-DEN-M", color: "Đen", size: "M", price: 350000 });
  });
});

describe("savePlan", () => {
  const base = draftFromProduct(product([variant(1, "Đen", "S"), variant(2, "Đen", "M", { version: 4 })]), {
    ...CLS,
    tagIds: ["t1"],
  });

  it("không đổi gì → không bước nào", () => {
    expect(savePlan(base, base)).toEqual([]);
  });

  it("thứ tự: mẫu → phân loại → thêm biến thể → sửa biến thể; chỉ gửi trường đã đổi", () => {
    let e = { ...base, name: "Tên mới", tagIds: ["t1", "t2"] };
    e = addOption(e, "size", "L");
    const m = e.rows.find((r) => r.size === "M")?.key ?? "";
    e = setRow(e, m, { price: "390.000", costPrice: "" });
    const l = e.rows.find((r) => r.size === "L")?.key ?? "";
    e = setRow(e, l, { price: "420.000" });
    const plan = savePlan(base, e);
    expect(plan.map((s) => s.kind)).toEqual(["product", "classification", "add", "variant"]);
    expect(plan[0]).toEqual({ kind: "product", body: { name: "Tên mới" } });
    expect(plan[1]).toEqual({
      kind: "classification",
      body: { categoryId: null, attributeValueIds: [], tagIds: ["t1", "t2"] },
    });
    expect(plan[2]).toMatchObject({ kind: "add", key: l, body: { sku: "DAM0123-DEN-L", color: "Đen", size: "L" } });
    expect(plan[3]).toEqual({
      kind: "variant",
      key: m,
      id: variant(2, "Đen", "M").id,
      body: { version: 4, price: 390000, costPrice: null },
    });
  });

  it("đổi trạng thái biến thể → Ngừng bán", () => {
    const k = base.rows[0]?.key ?? "";
    const plan = savePlan(base, setRow(base, k, { status: "discontinued" }));
    expect(plan).toEqual([
      { kind: "variant", key: k, id: variant(1, "Đen", "S").id, body: { version: 1, status: "discontinued" } },
    ]);
  });

  it("thứ tự nhãn khác nhau nhưng cùng tập → không đổi", () => {
    const b2 = { ...base, tagIds: ["a", "b"] };
    expect(savePlan(b2, { ...b2, tagIds: ["b", "a"] })).toEqual([]);
  });
});

describe("thứ tự biến thể (Task 513)", () => {
  const names = (d: Draft) => d.rows.map((r) => `${r.color}·${r.size}`);
  const base = draftFromProduct(
    product([variant(1, "Đen", "S"), variant(2, "Đen", "M"), variant(3, "Be", "S"), variant(4, "Be", "M")]),
    CLS,
  );

  it("dời dòng: moveRow đổi chỗ, đánh dấu dòng đã dời; dời ra ngoài biên → giữ trong bảng", () => {
    const d = moveRow(base, 2, 0);
    expect(names(d)).toEqual(["Be·S", "Đen·S", "Đen·M", "Be·M"]);
    expect(d.moved).toEqual([variant(3, "Be", "S").id]);
    expect(names(moveRow(base, 3, 99))).toEqual(names(base));
    expect(names(moveRow(base, 0, -1))).toEqual(names(base));
    expect(base.moved).toBeUndefined();
  });

  it("chưa dời → không bước order; dời rồi dời lại như cũ → không bước order", () => {
    expect(savePlan(base, base)).toEqual([]);
    expect(savePlan(base, moveRow(moveRow(base, 0, 1), 1, 0))).toEqual([]);
  });

  it("dời → một bước order gửi mọi biến thể theo thứ tự mới", () => {
    const e = moveRow(base, 3, 1);
    expect(savePlan(base, e)).toEqual([{ kind: "order" }]);
    expect(orderIds(e)).toEqual([1, 4, 2, 3].map((i) => variant(i, "x", "x").id));
  });

  it("chưa ai dời: dòng mới xếp theo màu × size sau các dòng đã lưu, không cần bước order", () => {
    const e = addOption(addOption(base, "size", "L"), "color", "Xanh");
    expect(names(e)).toEqual(["Đen·S", "Đen·M", "Be·S", "Be·M", "Đen·L", "Be·L", "Xanh·S", "Xanh·M", "Xanh·L"]);
    expect(savePlan(base, e).map((s) => s.kind)).toEqual(Array(5).fill("add"));
  });

  it("đã dời: dòng sinh thêm vào cuối; dòng mới cũng dời được → bước order sau thêm, trước sửa biến thể", () => {
    let e = moveRow(base, 3, 0);
    e = addOption(e, "size", "L");
    expect(names(e)).toEqual(["Be·M", "Đen·S", "Đen·M", "Be·S", "Đen·L", "Be·L"]);
    e = moveRow(e, 5, 1);
    e = setRow(e, e.rows[0]?.key ?? "", { price: "400.000" });
    expect(savePlan(base, e).map((s) => s.kind)).toEqual(["add", "add", "order", "variant"]);
  });

  it("dời một dòng mới chưa lưu nhưng dòng đã lưu không đổi chỗ với nhau → vẫn cần order nếu khác thứ tự máy chủ", () => {
    let e = addOption(base, "size", "L");
    e = moveRow(e, 4, 0);
    expect(savePlan(base, e).map((s) => s.kind)).toEqual(["add", "add", "order"]);
  });

  it("thêm biến thể xong: dòng giữ chỗ trong bản nháp, bản đã lưu thêm vào cuối như máy chủ", () => {
    let e = moveRow(base, 3, 0);
    e = addOption(e, "size", "L");
    const key = e.rows[4]?.key ?? "";
    const p = applyVariant({ base, edit: e }, key, variant(5, "Đen", "L"));
    expect(names(p.edit)).toEqual(["Be·M", "Đen·S", "Đen·M", "Be·S", "Đen·L", "Be·L"]);
    expect(names(p.base)).toEqual(["Đen·S", "Đen·M", "Be·S", "Be·M", "Đen·L"]);
    expect(p.edit.version).toBe(8);
  });

  it("bước order xong: bản đã lưu theo thứ tự máy chủ trả, version mới, hết đánh dấu → không còn thay đổi", () => {
    const e = moveRow(base, 3, 0);
    const p = applyOrder(
      { base, edit: e },
      product(
        [4, 1, 2, 3].map((i) => variant(i, "x", "x")),
        { version: 8 },
      ),
    );
    expect(names(p.base)).toEqual(["Be·M", "Đen·S", "Đen·M", "Be·S"]);
    expect(p.base.version).toBe(8);
    expect(p.edit.version).toBe(8);
    expect(p.edit.moved).toBeUndefined();
    expect(savePlan(p.base, p.edit)).toEqual([]);
  });

  it("tạo mẫu mới: dời dòng → createBody gửi biến thể theo thứ tự bảng", () => {
    const d = moveRow(newDraft(), 5, 0);
    expect(
      createBody(d)
        .variants.map((v) => `${v.color}·${v.size}`)
        .slice(0, 2),
    ).toEqual(["Be·L", "Đen·S"]);
  });
});

describe("bài viết trong bản nháp (Task 326)", () => {
  const ART: Product["article"] = [
    { type: "heading", text: "Chất liệu", level: 3 },
    { type: "paragraph", text: "Lụa <b>Hàn</b>" },
  ];
  const base = draftFromProduct(product([variant(1, "Đen", "S")], { article: ART }), CLS);

  it("mở mẫu: khối đọc từ article; không đổi → không bước nào", () => {
    expect(base.article.map((b) => b.type)).toEqual(["heading", "paragraph"]);
    expect(savePlan(base, { ...base, article: editBlocks(ART) })).toEqual([]);
  });

  it("đổi thứ tự khối → bước sửa mẫu gửi cả bài", () => {
    const e = { ...base, article: [...base.article].reverse() };
    expect(savePlan(base, e)).toEqual([{ kind: "product", body: { article: [...ART].reverse() } }]);
  });

  it("lưu xong: bản đã lưu nhận bài của máy chủ → không còn thay đổi", () => {
    const e = { ...base, article: base.article.slice(1) };
    const pair = applyProduct({ base, edit: e }, product([], { article: ART.slice(1), version: 8 }));
    expect(savePlan(pair.base, pair.edit)).toEqual([]);
  });

  it("validate: khối sai → không ok, lỗi theo khóa khối; createBody gửi bài khi có khối", () => {
    const bad = { ...newBlock("list") };
    const v = validate({ ...newDraft(), article: [bad] }, "create");
    expect(v.ok).toBe(false);
    expect(v.article).toEqual({ [bad.key]: "Danh sách cần ít nhất một dòng." });
    expect(createBody(newDraft()).article).toBeUndefined();
    expect(createBody({ ...newDraft(), article: editBlocks(ART) }).article).toEqual(ART);
  });
});

describe("số đo Dài/Rộng/Cao (Task 516, 517)", () => {
  const base = draftFromProduct(product([variant(1, "Đen", "S")], { measureCm: { length: 72.5, width: 20 } }), CLS);

  it("mở mẫu: ô số đo hiện số đã lưu (số lẻ viết dấu phẩy), số chưa nhập để trống; mẫu không có measureCm → ba ô trống", () => {
    expect(base.measure).toEqual({ length: "72,5", width: "20", height: "" });
    expect(draftFromProduct(product([variant(1, "Đen", "S")]), CLS).measure).toEqual({
      length: "",
      width: "",
      height: "",
    });
    expect(emptyDraft().measure).toEqual({ length: "", width: "", height: "" });
  });

  it("kiểm: cm 0,1–1.000, một chữ số thập phân (phẩy hay chấm), ô trống được; 0, 1000,1, hai số lẻ, chữ → câu dưới đúng ô", () => {
    expect(validate({ ...base, measure: { length: "0,1", width: "1000", height: " " } }, "edit").ok).toBe(true);
    expect(validate({ ...base, measure: { length: "72.5", width: "2,5", height: "1000,0" } }, "edit").ok).toBe(true);
    const v = validate({ ...base, measure: { length: "0", width: "1000,1", height: "2,55" } }, "edit");
    expect(v.ok).toBe(false);
    expect(v.fields.length).toBe(TEXT_BAD_MEASURE);
    expect(v.fields.width).toBe(TEXT_BAD_MEASURE);
    expect(v.fields.height).toBe(TEXT_BAD_MEASURE);
    expect(TEXT_BAD_MEASURE).toBe("Số cm từ 0,1 đến 1.000, tối đa một số lẻ");
    for (const bad of ["1.000", ",5", "5,", "1e2", "-3"])
      expect(validate({ ...base, measure: { length: bad, width: "", height: "" } }, "edit").ok).toBe(false);
    expect(
      validate({ ...base, measure: { length: "abc", width: "", height: "" } }, "edit").fields.length,
    ).toBeDefined();
  });

  it("tạo mẫu: chỉ gửi số đã nhập; không nhập số nào → không gửi measureCm", () => {
    let d = newDraft();
    for (const r of d.rows) d = setRow(d, r.key, { price: "350.000" });
    expect(createBody(d).measureCm).toBeUndefined();
    expect(createBody({ ...d, measure: { length: " 88 ", width: "", height: "3,5" } }).measureCm).toEqual({
      length: 88,
      height: 3.5,
    });
  });

  it("sửa: không đổi → không bước; đổi một ô → bước sửa mẫu gửi cả measureCm (số trống bỏ); xóa hết → null", () => {
    expect(savePlan(base, { ...base, measure: { length: "072.5", width: "20,0", height: "" } })).toEqual([]);
    expect(savePlan(base, { ...base, measure: { length: "", width: "20", height: "0,5" } })).toEqual([
      { kind: "product", body: { measureCm: { width: 20, height: 0.5 } } },
    ]);
    expect(savePlan(base, { ...base, measure: { length: "", width: "", height: "" } })).toEqual([
      { kind: "product", body: { measureCm: null } },
    ]);
  });

  it("đơn vị tính: tạo chỉ gửi khi khác Chiếc; sửa gửi chữ đã cắt khoảng trắng, rỗng là bỏ; lưu xong hết thay đổi", () => {
    let d = newDraft();
    for (const r of d.rows) d = setRow(d, r.key, { price: "350.000" });
    expect(d.unit).toBe("Chiếc");
    expect(createBody(d).unit).toBeUndefined();
    expect(createBody({ ...d, unit: " Bộ " }).unit).toBe("Bộ");
    expect(createBody({ ...d, unit: "" }).unit).toBe("");
    expect(savePlan(base, { ...base, unit: " Chiếc " })).toEqual([]);
    expect(savePlan(base, { ...base, unit: "Đôi " })).toEqual([{ kind: "product", body: { unit: "Đôi" } }]);
    expect(savePlan(base, { ...base, unit: "" })).toEqual([{ kind: "product", body: { unit: "" } }]);
    expect(changeSummary(savePlan(base, { ...base, unit: "Đôi" })).text).toContain("đơn vị tính");
    const edit = { ...base, unit: "Đôi" };
    const saved = applyProduct(
      { base, edit },
      product([variant(1, "Đen", "S")], { version: 8, unit: "Đôi", measureCm: { length: 72.5, width: 20 } }),
    );
    expect(savePlan(saved.base, saved.edit)).toEqual([]);
  });

  it("lưu xong: bản đã lưu nhận số đo của máy chủ → không còn thay đổi", () => {
    const edit = { ...base, measure: { length: "90", width: "", height: "" } };
    const saved = applyProduct(
      { base, edit },
      product([variant(1, "Đen", "S")], { version: 8, measureCm: { length: 90 } }),
    );
    expect(saved.base.measure).toEqual({ length: "90", width: "", height: "" });
    expect(savePlan(saved.base, saved.edit)).toEqual([]);
  });
});

describe("changeSummary (thanh Lưu, hộp hỏi khi rời trang)", () => {
  it("không có bước nào → 0 thay đổi, câu trống", () => {
    expect(changeSummary([])).toEqual({ count: 0, text: "" });
  });
  it("tên mẫu, giá bán 2 biến thể, 1 biến thể mới, phân loại, thứ tự", () => {
    const rows = [variant(1, "Đen", "S"), variant(2, "Đen", "M")];
    const base = draftFromProduct(product(rows), CLS);
    let edit = setRow({ ...base, name: "Tên khác", status: "discontinued" }, base.rows[0]?.key ?? "", {
      price: "390000",
    });
    edit = setRow(edit, base.rows[1]?.key ?? "", { price: "390000" });
    edit = addOption(edit, "size", "L");
    edit = { ...edit, categoryId: "c-khac" };
    const sum = changeSummary(savePlan(base, edit));
    expect(sum.text).toBe("tên mẫu, trạng thái, phân loại, 1 biến thể mới, giá bán 2 biến thể");
    expect(sum.count).toBe(5);
  });
});

describe("bảng Giá và tồn (16/12)", () => {
  it("nhóm theo màu: màu theo lần xuất hiện đầu, dòng trong nhóm giữ thứ tự bảng (kể cả bảng xen kẽ màu)", () => {
    const d = draftFromProduct(
      product([variant(1, "Đen", "S"), variant(2, "Be", "S"), variant(3, "đen", "M"), variant(4, "Be", "M")]),
      CLS,
    );
    const g = colorGroups(d);
    expect(g.map((x) => x.color)).toEqual(["Đen", "Be"]);
    expect(g.map((x) => x.rows.map((r) => r.size))).toEqual([
      ["S", "M"],
      ["S", "M"],
    ]);
  });
  it("dời trong nhóm: bảng xếp theo nhóm, dòng đánh dấu đã dời, không ra khỏi nhóm", () => {
    const d = draftFromProduct(
      product([variant(1, "Đen", "S"), variant(2, "Be", "S"), variant(3, "Đen", "M"), variant(4, "Be", "M")]),
      CLS,
    );
    const m = d.rows[2]?.key ?? "";
    const e = moveInGroup(d, m, 0);
    expect(e.rows.map((r) => `${r.color}${r.size}`)).toEqual(["ĐenM", "ĐenS", "BeS", "BeM"]);
    expect(e.moved).toEqual([m]);
    expect(moveInGroup(d, m, 9)).toBe(d); // đã ở cuối nhóm: không dời, không đánh dấu
    expect(moveInGroup(d, "khong-co", 0)).toBe(d);
  });
  it("đặt cùng lúc: cả mẫu hay một màu; ô trống không đổi; cả hai trống trả nguyên bản nháp", () => {
    const d = newDraft();
    const all = bulkSet(d, null, { price: "450.000", costPrice: "" });
    expect(all.rows.every((r) => r.price === "450.000" && r.costPrice === "")).toBe(true);
    const be = bulkSet(all, "be", { price: "", costPrice: "200.000" });
    expect(be.rows.filter((r) => r.costPrice === "200.000").map((r) => r.color)).toEqual(["Be", "Be", "Be"]);
    expect(be.rows.every((r) => r.price === "450.000")).toBe(true);
    expect(bulkSet(d, null, { price: " ", costPrice: "" })).toBe(d);
  });
  it("lãi gộp %: một chữ số lẻ; thiếu giá nhập, giá sai, giá bán 0 → null; lỗ thì âm", () => {
    expect(marginPct("449.000", "150.000")).toBe(66.6);
    expect(marginPct("449.000", "")).toBeNull();
    expect(marginPct("abc", "1")).toBeNull();
    expect(marginPct("0", "0")).toBeNull();
    expect(marginPct("100.000", "120.000")).toBe(-20);
  });
  it("đếm biến thể đang bán thiếu giá nhập (ngừng bán không tính)", () => {
    const d = draftFromProduct(
      product([
        variant(1, "Đen", "S", { costPrice: undefined }),
        variant(2, "Đen", "M", { costPrice: undefined, status: "discontinued" }),
        variant(3, "Đen", "L"),
      ]),
      CLS,
    );
    expect(missingCostCount(d)).toBe(1);
  });
});

/** Sản phẩm đã lưu, người xem không có quyền xem giá: máy chủ không trả costPrice. */
function loaded(cost: boolean): Draft {
  const extra = cost ? {} : { costPrice: undefined };
  return draftFromProduct(product([variant(1, "Đen", "S", extra), variant(2, "Đen", "M", extra)]), CLS);
}

describe("lưu sản phẩm: tiền và trường đã đổi", () => {
  it("thiếu quyền xem giá: sửa giá bán, lưu, không bước nào gửi costPrice", () => {
    for (const base of [loaded(false), loaded(true)]) {
      let edit = bulkSet(base, null, { price: "400.000", costPrice: "1.000" });
      edit = addOption(edit, "size", "L");
      const plan = savePlan(base, edit, { canCost: false });
      expect(plan.map((s) => s.kind)).toEqual(["add", "variant", "variant"]);
      expect(JSON.stringify(plan)).not.toContain("costPrice");
      expect(JSON.stringify(createBody(edit, { canCost: false }))).not.toContain("costPrice");
      const rows = validate(addOption(base, "size", "L"), "edit", { canCost: false }).rows;
      expect(Object.values(rows).some((e) => e.costPrice !== undefined)).toBe(false);
    }
  });

  it("PATCH chỉ gửi trường người dùng đổi", () => {
    const base = loaded(true);
    const first = base.rows[0]?.key ?? "";
    const edit = setRow({ ...base, name: "Đầm mới", status: "out_of_stock" }, first, { weight: "250" });
    expect(savePlan(base, edit)).toEqual([
      { kind: "product", body: { name: "Đầm mới", status: "out_of_stock" } },
      { kind: "variant", key: first, id: first, body: { version: 1, weightGrams: 250 } },
    ]);
  });

  it("dòng mới giữ khối lượng, tồn đầu, trạng thái sau khi máy chủ trả biến thể", () => {
    const base = loaded(true);
    let edit = addOption(base, "size", "L");
    const key = edit.rows.at(-1)?.key ?? "";
    edit = setRow(edit, key, { weight: "300", opening: "5", status: "discontinued" });
    const next = applyVariant({ base, edit }, key, variant(3, "Đen", "L"));
    expect(next.edit.rows.at(-1)).toMatchObject({ weight: "300", opening: "5", status: "discontinued" });
    expect(savePlan(next.base, next.edit).map((s) => (s.kind === "variant" ? s.body : s.kind))).toEqual([
      { version: 1, status: "discontinued", weightGrams: 300 },
    ]);
  });

  it("bỏ một dòng chưa lưu thì thêm màu khác không làm nó mọc lại", () => {
    let d = newDraft();
    d = removeRow(d, "new:Đen|S");
    d = addOption(d, "color", "Đỏ");
    expect(d.rows.some((r) => r.color === "Đen" && r.size === "S")).toBe(false);
    expect(d.rows.filter((r) => r.color === "Đỏ")).toHaveLength(3);
  });
});
