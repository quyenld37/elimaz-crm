// Luật của biểu mẫu sửa mẫu. Barcode tự sinh, chuẩn
// hóa SKU, kiểm trùng với mẫu khác đều ở API; ở đây chỉ dựng lưới màu × size, gợi ý SKU, đọc giá, báo lỗi trước cho
// ô trống/sai dạng, và chia lần lưu thành các bước theo version.
import type {
  AddVariantRequest,
  CreateProductRequest,
  MeasureCm,
  Product,
  ProductClassification,
  ProductStatus,
  UpdateProductRequest,
  UpdateVariantRequest,
  Variant,
  VariantStatus,
} from "../../api";
import { articleBody, checkArticle, editBlocks, sameArticle, type EditBlock } from "./articleRules";
import { moneyInput, parseMoney } from "../../shared/khung";

/** Giới hạn của hợp đồng (openapi.yaml: CatalogCode, Barcode, CreateProductRequest). */
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const BARCODE_RE = /^[0-9A-Za-z-]{4,32}$/;
export const MAX_NAME = 200;
/** Đơn vị tính in trên hóa đơn điện tử: tối đa 50 ký tự; máy chủ đặt "Chiếc" khi tạo mà không gửi. */
export const MAX_UNIT = 50;
export const DEFAULT_UNIT = "Chiếc";
export const MAX_DESCRIPTION = 1000;
export const MAX_OPTION = 50;
export const MAX_VARIANTS = 200;
/**
 * Số đo của mẫu: cm, mỗi số 0,1–1.000, tối đa một chữ số thập phân (máy chủ lưu mm số nguyên:
 * catalog.MinMeasureMm, MaxMeasureMm).
 */
export const MIN_MEASURE_MM = 1;
export const MAX_MEASURE_MM = 10000;
export const MEASURE_KEYS = ["length", "width", "height"] as const;
export type MeasureKey = (typeof MEASURE_KEYS)[number];
export const TEXT_BAD_MEASURE = "Số cm từ 0,1 đến 1.000, tối đa một số lẻ";

export interface VariantRow {
  /** Mã biến thể khi đã lưu; dòng mới: "new:<màu>|<size>". */
  key: string;
  id?: string;
  version?: number;
  color: string;
  size: string;
  sku: string;
  /** SKU còn là gợi ý (chưa sửa tay): đổi mã mẫu thì đổi theo. Chỉ dòng mới. */
  skuAuto: boolean;
  barcode: string;
  /** Chữ trong ô giá ("350.000"). */
  price: string;
  costPrice: string;
  status: VariantStatus;
  /** Cân nặng (gam), chữ trong ô. */
  weight: string;
  /** Tồn đầu gõ trong bảng (chỉ khi thêm mới). */
  opening: string;
}

export interface Draft {
  /** Version của mẫu lúc mở bản nháp (0 khi tạo mới); mọi bước lưu gửi version này. */
  version: number;
  code: string;
  name: string;
  description: string;
  status: ProductStatus;
  /** "" là chưa chọn. */
  categoryId: string;
  tagIds: string[];
  attributeValueIds: string[];
  colors: string[];
  sizes: string[];
  rows: VariantRow[];
  /** Bài viết dạng khối. */
  article: EditBlock[];
  /** Chữ trong ba ô số đo Dài, Rộng, Cao. */
  measure: Record<MeasureKey, string>;
  /** Đơn vị tính; "" là chưa có. */
  unit: string;
  /** Mã vạch của sản phẩm cha; "" là không có. */
  barcode: string;
  /** "" là chưa chọn. */
  brandId: string;
  /** Nhà cung cấp của sản phẩm, khác nhà cung cấp của phiếu tồn đầu; "" là chưa chọn. */
  supplierId: string;
  /** Chữ trong ô Giá sỉ; người thiếu quyền xem giá sỉ thì máy chủ không trả nên luôn trống. */
  wholesale: string;
  /**
   * Khóa các dòng nhân viên đã kéo, bấm ↑ ↓. Có giá trị: thứ tự do người đặt, dòng sinh thêm vào cuối;
   * không có: dòng mới xếp theo màu × size sau các dòng đã lưu.
   */
  moved?: readonly string[];
}

export type OptionKind = "color" | "size";

const norm = (s: string) => s.trim().toLocaleLowerCase("vi");
/** Số ký tự như máy chủ đếm (điểm mã Unicode). */
export const charCount = (s: string) => Array.from(s).length;

/** Bỏ dấu tiếng Việt, viết hoa, chỉ giữ chữ, số. */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** SKU gợi ý cho dòng mới: "<MÃ MẪU>-<MÀU>-<SIZE>" bỏ dấu, viết hoa, tối đa 64 ký tự. */
export function suggestSku(code: string, color: string, size: string): string {
  const head = code
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "D")
    .toUpperCase()
    .replace(/[^A-Z0-9._-]/g, "")
    .replace(/^[._-]+/, "");
  return [head, fold(color), fold(size)]
    .filter((p) => p !== "")
    .join("-")
    .slice(0, 64);
}

const newKey = (color: string, size: string) => `new:${color}|${size}`;

function sortRows(rows: VariantRow[], colors: readonly string[], sizes: readonly string[]): VariantRow[] {
  const ci = (c: string) => colors.findIndex((x) => norm(x) === norm(c));
  const si = (s: string) => sizes.findIndex((x) => norm(x) === norm(s));
  return [...rows].sort((a, b) => ci(a.color) - ci(b.color) || si(a.size) - si(b.size));
}

function savedRow(v: Variant): VariantRow {
  return {
    key: v.id,
    id: v.id,
    version: v.version,
    color: v.color,
    size: v.size,
    sku: v.sku,
    skuAuto: false,
    barcode: v.barcode,
    price: moneyInput(v.price),
    costPrice: moneyInput(v.costPrice),
    status: v.status,
    weight: v.weightGrams === undefined ? "" : String(v.weightGrams),
    opening: "",
  };
}

export function emptyDraft(): Draft {
  return {
    version: 0,
    code: "",
    name: "",
    description: "",
    status: "draft",
    categoryId: "",
    tagIds: [],
    attributeValueIds: [],
    colors: [],
    sizes: [],
    rows: [],
    article: [],
    measure: measureText(undefined),
    unit: DEFAULT_UNIT,
    barcode: "",
    brandId: "",
    supplierId: "",
    wholesale: "",
  };
}

/** Mã vạch, thương hiệu, nhà cung cấp, giá sỉ của bản đã lưu. */
const detailsOf = (p: Product) => ({
  barcode: p.barcode,
  brandId: p.brandId ?? "",
  supplierId: p.supplierId ?? "",
  wholesale: moneyInput(p.wholesalePrice),
});

/** Ô số đo từ measureCm của máy chủ (số vắng mặt → ô trống; số lẻ viết dấu phẩy: 72,5). */
function measureText(m: MeasureCm | undefined): Record<MeasureKey, string> {
  const t = (v: number | undefined) => (v === undefined ? "" : String(v).replace(".", ","));
  return { length: t(m?.length), width: t(m?.width), height: t(m?.height) };
}

/**
 * Số cm của một ô số đo ("72,5" hay "72.5" → 72.5): undefined khi trống; null khi sai (ngoài 0,1–1.000 hay hơn một
 * chữ số thập phân). Đếm theo mm số nguyên nên hai cách viết cùng số cho cùng kết quả.
 */
function measureNumber(s: string): number | null | undefined {
  const t = s.trim();
  if (t === "") return undefined;
  const m = /^([0-9]{1,4})(?:[.,]([0-9]))?$/.exec(t);
  if (m === null) return null;
  const mm = Number(m[1]) * 10 + Number(m[2] ?? "0");
  return mm >= MIN_MEASURE_MM && mm <= MAX_MEASURE_MM ? mm / 10 : null;
}

/** measureCm gửi đi (gọi sau validate): chỉ các ô có số; không ô nào → undefined. */
function measureBody(m: Record<MeasureKey, string>): MeasureCm | undefined {
  const out: MeasureCm = {};
  for (const k of MEASURE_KEYS) {
    const n = measureNumber(m[k]);
    if (typeof n === "number") out[k] = n;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

const sameMeasure = (a: Record<MeasureKey, string>, b: Record<MeasureKey, string>) =>
  MEASURE_KEYS.every((k) => measureNumber(a[k]) === measureNumber(b[k]));

/**
 * Bản nháp từ mẫu đã lưu và phân loại của nó. Version là số nhỏ hơn của hai lần đọc: đọc lệch nhau thì lần lưu báo
 * version_conflict chứ không đè thay đổi của người khác.
 */
export function draftFromProduct(p: Product, c: ProductClassification): Draft {
  const colors: string[] = [];
  const sizes: string[] = [];
  for (const v of p.variants) {
    if (!colors.some((x) => norm(x) === norm(v.color))) colors.push(v.color);
    if (!sizes.some((x) => norm(x) === norm(v.size))) sizes.push(v.size);
  }
  return {
    version: Math.min(p.version, c.version),
    code: p.code,
    name: p.name,
    description: p.description,
    status: p.status,
    categoryId: c.categoryId ?? "",
    tagIds: [...c.tagIds],
    attributeValueIds: [...c.attributeValueIds],
    colors,
    sizes,
    rows: p.variants.map(savedRow),
    article: editBlocks(p.article),
    measure: measureText(p.measureCm),
    unit: p.unit,
    ...detailsOf(p),
  };
}

/** Thêm màu hay size; thêm dòng mới cho mọi tổ hợp còn thiếu. Rỗng, quá dài hay trùng (không kể hoa thường) → bỏ qua. */
export function addOption(d: Draft, kind: OptionKind, value: string): Draft {
  const v = value.trim();
  const list = kind === "color" ? d.colors : d.sizes;
  if (v === "" || charCount(v) > MAX_OPTION || list.some((x) => norm(x) === norm(v))) return d;
  const colors = kind === "color" ? [...d.colors, v] : d.colors;
  const sizes = kind === "size" ? [...d.sizes, v] : d.sizes;
  const rows = [...d.rows];
  for (const c of colors)
    for (const s of sizes) {
      // Chỉ ghép với giá trị vừa thêm: dòng người dùng đã bỏ không mọc lại.
      if ((kind === "color" ? c : s) !== v) continue;
      if (rows.some((r) => norm(r.color) === norm(c) && norm(r.size) === norm(s))) continue;
      rows.push({
        key: newKey(c, s),
        color: c,
        size: s,
        sku: suggestSku(d.code, c, s),
        skuAuto: true,
        barcode: "",
        price: "",
        costPrice: "",
        status: "active",
        weight: "",
        opening: "",
      });
    }
  return { ...d, colors, sizes, rows: d.moved === undefined ? arrange(rows, colors, sizes) : rows };
}

/** Chưa ai dời: dòng đã lưu giữ thứ tự (của máy chủ), dòng mới xếp theo màu × size phía sau. */
function arrange(rows: VariantRow[], colors: readonly string[], sizes: readonly string[]): VariantRow[] {
  return [
    ...rows.filter((r) => r.id !== undefined),
    ...sortRows(
      rows.filter((r) => r.id === undefined),
      colors,
      sizes,
    ),
  ];
}

/** Dời dòng ở chỗ from tới chỗ to (kéo thả, nút ↑ ↓); to ngoài biên thì về đầu/cuối bảng. */
export function moveRow(d: Draft, from: number, to: number): Draft {
  const row = d.rows[from];
  const at = Math.min(Math.max(to, 0), d.rows.length - 1);
  if (row === undefined || at === from) return d;
  const rows = d.rows.filter((_, i) => i !== from);
  rows.splice(at, 0, row);
  const moved = d.moved ?? [];
  return { ...d, rows, moved: moved.includes(row.key) ? moved : [...moved, row.key] };
}

/** Thân bước order: mã mọi biến thể theo thứ tự bảng (gọi sau các bước thêm: mọi dòng đã có mã). */
export function orderIds(d: Draft): string[] {
  return d.rows.flatMap((r) => (r.id === undefined ? [] : [r.id]));
}

export const rowHas = (r: VariantRow, kind: OptionKind, value: string) =>
  norm(kind === "color" ? r.color : r.size) === norm(value);

/** Bỏ được màu/size khi không biến thể đã lưu nào dùng nó (biến thể đã lưu chỉ chuyển Ngừng bán). */
export function canRemoveOption(d: Draft, kind: OptionKind, value: string): boolean {
  return !d.rows.some((r) => r.id !== undefined && rowHas(r, kind, value));
}

export function removeOption(d: Draft, kind: OptionKind, value: string): Draft {
  if (!canRemoveOption(d, kind, value)) return d;
  const drop = (l: string[]) => l.filter((x) => norm(x) !== norm(value));
  return {
    ...d,
    colors: kind === "color" ? drop(d.colors) : d.colors,
    sizes: kind === "size" ? drop(d.sizes) : d.sizes,
    rows: d.rows.filter((r) => !rowHas(r, kind, value)),
  };
}

/** Bỏ một dòng chưa lưu; màu, size không còn dòng nào thì bỏ khỏi ô chọn. */
export function removeRow(d: Draft, key: string): Draft {
  const rows = d.rows.filter((r) => r.key !== key || r.id !== undefined);
  return {
    ...d,
    rows,
    colors: d.colors.filter((c) => rows.some((r) => norm(r.color) === norm(c))),
    sizes: d.sizes.filter((s) => rows.some((r) => norm(r.size) === norm(s))),
  };
}

/** Đổi mã mẫu; SKU gợi ý của dòng mới chưa sửa tay đổi theo. */
export function setCode(d: Draft, code: string): Draft {
  return {
    ...d,
    code,
    rows: d.rows.map((r) => (r.id === undefined && r.skuAuto ? { ...r, sku: suggestSku(code, r.color, r.size) } : r)),
  };
}

export type RowPatch = Partial<
  Pick<VariantRow, "sku" | "barcode" | "price" | "costPrice" | "status" | "weight" | "opening">
>;

export function setRow(d: Draft, key: string, patch: RowPatch): Draft {
  return {
    ...d,
    rows: d.rows.map((r) =>
      r.key === key ? { ...r, ...patch, skuAuto: patch.sku === undefined ? r.skuAuto : false } : r,
    ),
  };
}

export interface RowErrors {
  sku?: string;
  barcode?: string;
  price?: string;
  costPrice?: string;
  weight?: string;
  opening?: string;
}

export interface Validation {
  ok: boolean;
  fields: {
    code?: string;
    name?: string;
    description?: string;
    variants?: string;
    colors?: string;
    sizes?: string;
    article?: string;
    barcode?: string;
    wholesale?: string;
  } & Partial<Record<MeasureKey, string>>;
  rows: Record<string, RowErrors>;
  /** Khóa khối bài viết → câu lỗi. */
  article: Record<string, string>;
}

export const TEXT_SKU_DUP = "Trùng mã với dòng khác";
const TEXT_BAD_BARCODE = "Mã vạch 4–32 ký tự chữ không dấu, số";
export const TEXT_BARCODE_DUP = "Trùng mã vạch với dòng khác";
export const MAX_WEIGHT = 50_000;
export const MAX_QTY = 1_000_000;

/** Số nguyên trong khoảng [min, max] từ chữ trong ô (bỏ dấu chấm nghìn); trống → undefined, sai → null. */
export function parseCount(text: string, min: number, max: number): number | null | undefined {
  const t = text.trim().replace(/\./gu, "");
  if (t === "") return undefined;
  const n = /^\d+$/u.test(t) ? Number(t) : NaN;
  return n >= min && n <= max ? n : null;
}

/** `canCost: false`: người xem không có quyền xem giá, không kiểm và không gửi giá nhập. */
export interface CostRule {
  canCost?: boolean;
}
export const TEXT_BAD_PRICE = "Giá không hợp lệ";

/** Kiểm trước khi gửi. "create": có kiểm mã mẫu (mẫu đã lưu không đổi mã). */
export function validate(d: Draft, mode: "create" | "edit", { canCost = true }: CostRule = {}): Validation {
  const fields: Validation["fields"] = {};
  if (mode === "create") {
    if (d.code.trim() === "") fields.code = "Nhập mã sản phẩm";
    else if (!CODE_RE.test(d.code.trim())) fields.code = "Mã chỉ gồm chữ không dấu, số, dấu . _ - (tối đa 64 ký tự)";
    // Đợt 1: sản phẩm phải có cả màu và size (máy chủ bắt có màu).
    if (d.colors.length === 0) fields.colors = "Chọn ít nhất một màu";
    if (d.sizes.length === 0) fields.sizes = "Chọn ít nhất một size";
  }
  const nameLen = charCount(d.name.trim());
  if (nameLen === 0) fields.name = "Nhập tên sản phẩm";
  else if (nameLen > MAX_NAME) fields.name = "Tên tối đa 200 ký tự";
  if (charCount(d.description) > MAX_DESCRIPTION) fields.description = "Mô tả ngắn tối đa 1.000 ký tự";
  if (d.rows.length > MAX_VARIANTS) fields.variants = "Một sản phẩm tối đa 200 dòng màu, size";
  for (const k of MEASURE_KEYS) if (measureNumber(d.measure[k]) === null) fields[k] = TEXT_BAD_MEASURE;
  const barcode = d.barcode.trim();
  if (barcode !== "" && !BARCODE_RE.test(barcode)) fields.barcode = TEXT_BAD_BARCODE;
  if (d.wholesale.trim() !== "" && parseMoney(d.wholesale) === null) fields.wholesale = TEXT_BAD_PRICE;
  const art = checkArticle(d.article);
  if (art.article !== undefined) fields.article = art.article;

  const skuCount = new Map<string, number>();
  for (const r of d.rows) {
    const k = r.sku.trim().toUpperCase();
    if (k !== "") skuCount.set(k, (skuCount.get(k) ?? 0) + 1);
  }
  const rows: Record<string, RowErrors> = {};
  for (const r of d.rows) {
    const e: RowErrors = {};
    const sku = r.sku.trim();
    if (sku === "") e.sku = "Nhập mã";
    else if (!CODE_RE.test(sku)) e.sku = "Mã chỉ gồm chữ không dấu, số, dấu . _ -";
    else if ((skuCount.get(sku.toUpperCase()) ?? 0) > 1) e.sku = TEXT_SKU_DUP;
    const bc = r.barcode.trim();
    if (bc === "" && r.id !== undefined) e.barcode = "Mã vạch đã lưu không để trống được";
    else if (bc !== "" && !BARCODE_RE.test(bc)) e.barcode = TEXT_BAD_BARCODE;
    else if (bc !== "" && d.rows.some((x) => x !== r && x.barcode.trim() === bc)) e.barcode = TEXT_BARCODE_DUP;
    if (r.price.trim() === "") e.price = "Nhập giá bán";
    else if (parseMoney(r.price) === null) e.price = TEXT_BAD_PRICE;
    // Biến thể mới phải có giá nhập (chủ shop 15/12, để tính lãi gộp); biến thể cũ chưa có vẫn lưu được.
    if (!canCost) {
      /* không thấy ô giá nhập */
    } else if (r.costPrice.trim() === "") {
      if (r.id === undefined) e.costPrice = "Nhập giá nhập";
    } else if (parseMoney(r.costPrice) === null) e.costPrice = TEXT_BAD_PRICE;
    if (parseCount(r.weight, 1, MAX_WEIGHT) === null) e.weight = "Từ 1 đến 50.000 gram";
    if (parseCount(r.opening, 0, MAX_QTY) === null) e.opening = "Số từ 0 đến 1.000.000";
    if (Object.keys(e).length > 0) rows[r.key] = e;
  }
  return {
    ok: Object.keys(fields).length === 0 && Object.keys(rows).length === 0 && Object.keys(art.blocks).length === 0,
    fields,
    rows,
    article: art.blocks,
  };
}

// Gọi sau validate: ô giá đã đọc được.
const money = (s: string) => parseMoney(s) ?? 0;
const optMoney = (s: string) => (s.trim() === "" ? undefined : money(s));

function variantInput(r: VariantRow, canCost: boolean): Omit<AddVariantRequest, "productVersion"> {
  const bc = r.barcode.trim();
  const cost = canCost ? optMoney(r.costPrice) : undefined;
  return {
    sku: r.sku.trim(),
    ...(bc === "" ? {} : { barcode: bc }),
    color: r.color,
    size: r.size,
    price: money(r.price),
    ...(cost === undefined ? {} : { costPrice: cost }),
  };
}

/** Thân createProduct: một yêu cầu kèm mọi biến thể (khóa chống trùng → chỉ một mẫu dù gửi lại). */
export function createBody(d: Draft, { canCost = true }: CostRule = {}): CreateProductRequest {
  const out: CreateProductRequest = {
    code: d.code.trim(),
    name: d.name.trim(),
    // Đang bán phải đủ ảnh, danh mục: tạo ở Mới, đổi trạng thái ở bước cuối (launching).
    status: d.status === "active" ? "draft" : d.status,
    variants: d.rows.map((r) => variantInput(r, canCost)),
  };
  if (d.description !== "") out.description = d.description;
  if (d.article.length > 0) out.article = articleBody(d.article);
  const m = measureBody(d.measure);
  if (m !== undefined) out.measureCm = m;
  if (d.unit.trim() !== DEFAULT_UNIT) out.unit = d.unit.trim();
  if (d.barcode.trim() !== "") out.barcode = d.barcode.trim();
  if (d.brandId !== "") out.brandId = d.brandId;
  if (d.supplierId !== "") out.supplierId = d.supplierId;
  const wholesale = optMoney(d.wholesale);
  if (wholesale !== undefined) out.wholesalePrice = wholesale;
  return out;
}

export interface ClassificationBody {
  categoryId: string | null;
  attributeValueIds: string[];
  tagIds: string[];
}

export type SaveStep =
  | { kind: "product"; body: Omit<UpdateProductRequest, "version"> }
  | { kind: "classification"; body: ClassificationBody }
  | { kind: "add"; key: string; body: Omit<AddVariantRequest, "productVersion"> }
  | { kind: "order" }
  | { kind: "variant"; key: string; id: string; body: UpdateVariantRequest };

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");

export function classificationBody(d: Draft): ClassificationBody {
  return {
    categoryId: d.categoryId === "" ? null : d.categoryId,
    attributeValueIds: [...d.attributeValueIds],
    tagIds: [...d.tagIds],
  };
}

/** Phân loại khác bản đã lưu (thứ tự nhãn, giá trị không tính). */
export function classificationChanged(base: Draft, edit: Draft): boolean {
  return (
    base.categoryId !== edit.categoryId ||
    !sameSet(base.tagIds, edit.tagIds) ||
    !sameSet(base.attributeValueIds, edit.attributeValueIds)
  );
}

/**
 * Lần lưu này đưa sản phẩm từ Mới sang Đang bán: máy chủ kiểm ảnh, danh mục, giá, nên bước đổi trạng thái đi sau cùng,
 * không nằm trong savePlan.
 */
export const launching = (base: Draft, edit: Draft) => base.status === "draft" && edit.status === "active";

/**
 * Các bước lưu bản nháp edit so với bản đã lưu base, theo thứ tự: sửa mẫu → phân loại → thêm biến thể → sắp thứ tự
 * biến thể → sửa biến thể. Bốn bước đầu khóa theo version của mẫu (mỗi bước +1); sửa biến thể chỉ kiểm version của
 * biến thể nên đi sau cùng. Sắp thứ tự chỉ khi thứ tự bảng khác thứ tự máy chủ sẽ có sau các bước thêm (dòng đã lưu
 * theo base, dòng thêm nối cuối theo thứ tự gửi).
 * Gọi sau validate.
 */
export function savePlan(base: Draft, edit: Draft, { canCost = true }: CostRule = {}): SaveStep[] {
  const steps: SaveStep[] = [];
  const p: Omit<UpdateProductRequest, "version"> = {};
  if (edit.name.trim() !== base.name) p.name = edit.name.trim();
  if (edit.description !== base.description) p.description = edit.description;
  if (edit.status !== base.status && !launching(base, edit)) p.status = edit.status;
  if (!sameArticle(base.article, edit.article)) p.article = articleBody(edit.article);
  if (!sameMeasure(base.measure, edit.measure)) p.measureCm = measureBody(edit.measure) ?? null;
  if (edit.unit.trim() !== base.unit) p.unit = edit.unit.trim();
  if (edit.barcode.trim() !== base.barcode) p.barcode = edit.barcode.trim();
  if (edit.brandId !== base.brandId) p.brandId = edit.brandId === "" ? null : edit.brandId;
  if (edit.supplierId !== base.supplierId) p.supplierId = edit.supplierId === "" ? null : edit.supplierId;
  const wholesale = optMoney(edit.wholesale);
  if (wholesale !== optMoney(base.wholesale)) p.wholesalePrice = wholesale ?? null;
  if (Object.keys(p).length > 0) steps.push({ kind: "product", body: p });
  if (classificationChanged(base, edit)) steps.push({ kind: "classification", body: classificationBody(edit) });
  for (const r of edit.rows)
    if (r.id === undefined) steps.push({ kind: "add", key: r.key, body: variantInput(r, canCost) });
  const server = [
    ...base.rows.filter((b) => edit.rows.some((r) => r.key === b.key)).map((b) => b.key),
    ...edit.rows.filter((r) => r.id === undefined).map((r) => r.key),
  ];
  if (server.join("\n") !== edit.rows.map((r) => r.key).join("\n")) steps.push({ kind: "order" });
  for (const r of edit.rows) {
    const b = base.rows.find((x) => x.key === r.key);
    if (r.id === undefined || r.version === undefined || b === undefined) continue;
    const body: UpdateVariantRequest = { version: r.version };
    if (r.sku.trim() !== b.sku) body.sku = r.sku.trim();
    if (r.barcode.trim() !== b.barcode) body.barcode = r.barcode.trim();
    if (money(r.price) !== money(b.price)) body.price = money(r.price);
    const cost = optMoney(r.costPrice);
    if (canCost && cost !== optMoney(b.costPrice)) body.costPrice = cost ?? null;
    if (r.status !== b.status) body.status = r.status;
    const weight = parseCount(r.weight, 1, MAX_WEIGHT) ?? null;
    if (weight !== (parseCount(b.weight, 1, MAX_WEIGHT) ?? null)) body.weightGrams = weight;
    if (Object.keys(body).length > 1) steps.push({ kind: "variant", key: r.key, id: r.id, body });
  }
  return steps;
}

export interface Pair {
  base: Draft;
  edit: Draft;
}

/**
 * Bước sửa mẫu xong: bản đã lưu nhận tên, mô tả, trạng thái, bài viết, số đo, đơn vị tính, mã vạch, thương hiệu,
 * nhà cung cấp, giá sỉ mới; cả hai nhận version mới.
 */
export function applyProduct({ base, edit }: Pair, p: Product): Pair {
  return {
    base: {
      ...base,
      name: p.name,
      description: p.description,
      status: p.status,
      article: editBlocks(p.article),
      measure: measureText(p.measureCm),
      unit: p.unit,
      ...detailsOf(p),
      version: p.version,
    },
    edit: { ...edit, version: p.version },
  };
}

/** Bước phân loại xong. */
export function applyClassification({ base, edit }: Pair, c: ProductClassification): Pair {
  return {
    base: {
      ...base,
      categoryId: c.categoryId ?? "",
      tagIds: [...c.tagIds],
      attributeValueIds: [...c.attributeValueIds],
      version: c.version,
    },
    edit: { ...edit, version: c.version },
  };
}

/**
 * Bước thêm hay sửa biến thể key xong: dòng thành bản đã lưu (SKU chuẩn hóa, barcode tự sinh của máy chủ) ở cả hai
 * bản; version mẫu +1 (máy chủ tăng đúng 1 trong cùng transaction).
 */
export function applyVariant({ base, edit }: Pair, key: string, v: Variant): Pair {
  const row = savedRow(v);
  const put = (d: Draft): Draft => {
    const has = d.rows.some((r) => r.key === key);
    const rows = has ? d.rows.map((r) => (r.key === key ? row : r)) : [...d.rows, row];
    return {
      ...d,
      version: d.version + 1,
      colors: d.colors.some((x) => norm(x) === norm(v.color)) ? d.colors : [...d.colors, v.color],
      sizes: d.sizes.some((x) => norm(x) === norm(v.size)) ? d.sizes : [...d.sizes, v.size],
      rows,
    };
  };
  // Dòng giữ chỗ trong bản nháp; bản đã lưu nhận dòng thêm ở cuối như máy chủ (vị trí = cuối + 1).
  const next = { base: put(base), edit: put(edit) };
  const old = edit.rows.find((r) => r.key === key);
  // Lệnh thêm biến thể không mang khối lượng, trạng thái: giữ chữ đang gõ để bước sửa biến thể gửi tiếp.
  if (old === undefined || old.id !== undefined) return next;
  const { weight, opening, status } = old;
  return {
    ...next,
    edit: { ...next.edit, rows: next.edit.rows.map((r) => (r.key === v.id ? { ...r, weight, opening, status } : r)) },
  };
}

/** Bước sắp thứ tự xong: bản đã lưu theo thứ tự máy chủ trả; cả hai nhận version mới; hết đánh dấu dòng đã dời. */
export function applyOrder({ base, edit }: Pair, p: Product): Pair {
  const rows = p.variants.flatMap((v) => {
    const r = base.rows.find((x) => x.id === v.id);
    return r === undefined ? [savedRow(v)] : [r];
  });
  const next: Draft = { ...edit, version: p.version };
  delete next.moved;
  return { base: { ...base, rows, version: p.version }, edit: next };
}

const NUMBER_VI = new Intl.NumberFormat("vi-VN");

/** Việc cần lưu theo từng bước, dựng câu "tên mẫu, giá bán 2 biến thể" cho thanh Lưu và hộp hỏi khi rời trang. */
export function changeSummary(plan: readonly SaveStep[]): { count: number; text: string } {
  const items: string[] = [];
  const PRODUCT_FIELD: Readonly<Record<string, string>> = {
    name: "tên mẫu",
    description: "mô tả",
    status: "trạng thái",
    article: "bài viết",
    measureCm: "số đo",
    unit: "đơn vị tính",
    barcode: "mã vạch",
    brandId: "thương hiệu",
    supplierId: "nhà cung cấp",
    wholesalePrice: "giá sỉ",
  };
  const variantFields = new Map<string, number>();
  let added = 0;
  for (const s of plan) {
    switch (s.kind) {
      case "product":
        for (const k of Object.keys(s.body)) items.push(PRODUCT_FIELD[k] ?? k);
        break;
      case "classification":
        items.push("phân loại");
        break;
      case "add":
        added++;
        break;
      case "order":
        items.push("thứ tự biến thể");
        break;
      case "variant":
        for (const k of Object.keys(s.body)) {
          if (k === "version") continue;
          variantFields.set(k, (variantFields.get(k) ?? 0) + 1);
        }
        break;
    }
  }
  if (added > 0) items.push(`${NUMBER_VI.format(added)} biến thể mới`);
  const VARIANT_FIELD: Readonly<Record<string, string>> = {
    sku: "SKU",
    barcode: "barcode",
    price: "giá bán",
    costPrice: "giá nhập",
    status: "trạng thái",
    weightGrams: "khối lượng",
  };
  for (const [k, n] of variantFields) items.push(`${VARIANT_FIELD[k] ?? k} ${NUMBER_VI.format(n)} biến thể`);
  return { count: items.length, text: items.join(", ") };
}

// ---- Bảng "Giá và tồn" ----

/** Biến thể theo nhóm màu: màu theo thứ tự xuất hiện đầu tiên trong bảng, trong nhóm giữ thứ tự bảng. */
export function colorGroups(d: Draft): { color: string; rows: VariantRow[] }[] {
  const groups = new Map<string, { color: string; rows: VariantRow[] }>();
  for (const r of d.rows) {
    const k = norm(r.color);
    const g = groups.get(k);
    if (g === undefined) groups.set(k, { color: r.color, rows: [r] });
    else g.rows.push(r);
  }
  return Array.from(groups.values());
}

/**
 * Dời một dòng tới vị trí `to` trong nhóm màu của nó. Bảng xếp lại theo nhóm trước (thứ tự khách thấy trên web là thứ
 * tự hiện trên màn), rồi moveRow đánh dấu dòng đã dời để bước order gửi đúng thứ tự này.
 */
export function moveInGroup(d: Draft, key: string, to: number): Draft {
  const groups = colorGroups(d);
  const g = groups.find((x) => x.rows.some((r) => r.key === key));
  if (g === undefined) return d;
  const from = g.rows.findIndex((r) => r.key === key);
  const at = Math.min(Math.max(to, 0), g.rows.length - 1);
  if (at === from) return d;
  const flat = groups.flatMap((x) => x.rows);
  const first = g.rows[0];
  if (first === undefined) return d;
  const start = flat.indexOf(first);
  return moveRow({ ...d, rows: flat }, start + from, start + at);
}

/** Đặt cùng lúc giá bán, giá nhập cho cả mẫu (color null) hay một màu; ô để trống thì không đổi. */
export function bulkSet(d: Draft, color: string | null, patch: { price: string; costPrice: string }): Draft {
  const p: RowPatch = {};
  if (patch.price.trim() !== "") p.price = patch.price.trim();
  if (patch.costPrice.trim() !== "") p.costPrice = patch.costPrice.trim();
  if (Object.keys(p).length === 0) return d;
  return {
    ...d,
    rows: d.rows.map((r) => (color === null || norm(r.color) === norm(color) ? { ...r, ...p } : r)),
  };
}

/** Lãi gộp % (làm tròn một chữ số lẻ) từ chữ trong ô giá; thiếu, sai hay giá bán 0 → null. */
export function marginPct(price: string, cost: string): number | null {
  const pr = parseMoney(price);
  const co = cost.trim() === "" ? null : parseMoney(cost);
  if (pr === null || co === null || pr <= 0) return null;
  return Math.round(((pr - co) / pr) * 1000) / 10;
}

/** Số biến thể đang bán chưa có giá nhập (khung báo trên bảng). */
export function missingCostCount(d: Draft): number {
  return d.rows.filter((r) => r.status === "active" && r.costPrice.trim() === "").length;
}
