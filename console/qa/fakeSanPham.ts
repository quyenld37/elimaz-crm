// Dữ liệu khó riêng của module Sản phẩm cho API giả: bộ sinh theo schema (qa/fakeApi.ts) không tạo được tồn
// âm, mẫu nhiều biến thể (mảng lồng tối đa 2 dòng), ảnh mất, số dư khớp biến thể của mẫu. Phần lớn chỉ áp ở hồ sơ
// "tron" (mỗi dòng một kiểu khó; ca "-kho" của máy dò vỡ và mặc định của dev:gia); hồ sơ khác chỉ sửa chỗ bộ sinh vẽ
// sai (size lặp, số đếm của "rong") và kết quả kiểm của bản nhập ("mot" hợp lệ).
// Dữ liệu bịa, tất định; ảnh trỏ tên miền QA_HOST (công cụ chụp trả ảnh giả, không gọi ra ngoài).
import type { ProfileName } from "./hardData.ts";
import { HARD_MONEY, HARD_NAME_60, HARD_TEXT_120 } from "./hardData.ts";
import { SUA } from "./fakeSanPhamList.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

export const SP_CODE = "DAM0123-DAIQUAGOI-2026";
const COLORS = ["Be sữa", "Đen", "Xanh rêu đậm pha ánh kim tuyến", HARD_NAME_60];
const SIZES = ["XS", "S", "M", "L", "XL", "XXL"];
/** Tồn có thể bán theo dòng: âm (thiếu so với phần giữ), 0, sắp hết, rất lớn, thường. */
const STOCKS = [-7, 0, 3, 99_999, 12];
const PRICES: readonly [number, number][] = [
  [450_000, 450_000],
  [199_000, HARD_MONEY],
  [0, 0],
  [1_250_000, 1_890_000],
];

const vid = (i: number) => `0195f3b2-0000-7000-8000-${(0xa000 + i).toString(16).padStart(12, "0")}`;
const img = (n: number, w: number) => ({
  width: w,
  format: "jpeg",
  url: `https://qa.invalid/sp-${String(n)}-${String(w)}.jpg`,
});

/** Mẫu nhiều biến thể: 4 màu (một màu tên dài) × 6 size = 24 biến thể; giá 0/lớn; thiếu giá nhập; có biến thể ngừng bán. */
function variants(productId: string): Obj[] {
  return COLORS.flatMap((color, c) =>
    SIZES.map((size, s) => {
      const i = c * SIZES.length + s;
      return {
        id: vid(i),
        productId,
        sku: `${SP_CODE}-${String(c + 1)}-${size}`,
        barcode: i % 5 === 0 ? "" : `893456789${String(1000 + i)}`,
        color,
        size,
        price: i === 7 ? HARD_MONEY : i === 9 ? 0 : 450_000 + c * 50_000,
        ...(i % 4 === 3 ? {} : { costPrice: 180_000 + c * 20_000 }),
        status: i === 5 || i === 17 ? "discontinued" : "active",
        version: 2,
      };
    }),
  );
}

function images(): Obj[] {
  return [0, 1, 2, 3, 4].map((n) => ({
    id: `0195f3b2-0000-7000-8000-${(0xb000 + n).toString(16).padStart(12, "0")}`,
    fileId: `0195f3b2-0000-7000-8000-${(0xc000 + n).toString(16).padStart(12, "0")}`,
    position: n,
    ...(n === 1 ? { color: "Đen" } : n === 3 ? { color: "Màu cũ đã đổi tên" } : {}),
    // Ảnh 3 mất (kho tệp không còn): ô "Ảnh bị mất"; ảnh 2 gắn màu, ảnh 4 gắn màu không còn biến thể.
    status: n === 2 ? "lost" : "ready",
    ...(n === 2 ? {} : { variants: [img(n, 160), img(n, 480)] }),
  }));
}

function product(body: Obj): Obj {
  const id = typeof body.id === "string" ? body.id : vid(999);
  return {
    ...body,
    code: SP_CODE,
    name: HARD_TEXT_120,
    description: "Chất lụa Hàn mềm, không nhăn.\nĐứng dáng, hợp đi làm và dự tiệc nhẹ. <b>chữ thô</b> không chạy.",
    status: "active",
    variants: variants(id),
    images: images(),
    article: [
      { type: "heading", text: "Chất liệu", level: 2 },
      { type: "paragraph", text: HARD_TEXT_120 },
      { type: "list", items: ["Lụa Hàn", "Không nhăn", HARD_NAME_60] },
      { type: "image", fileId: "0195f3b2-0000-7000-8000-00000000c000", caption: "Ảnh mặc thử" },
    ],
  };
}

function listItems(body: Obj): Obj {
  const items = Array.isArray(body.items) ? body.items : [];
  return {
    ...body,
    items: items.map((it: unknown, i) => {
      if (!isObj(it)) return it;
      const [min, max] = PRICES[i % PRICES.length] ?? [0, 0];
      const cover =
        i % 3 === 1
          ? { imageId: vid(500 + i), status: "lost" }
          : i % 3 === 2
            ? undefined
            : { imageId: vid(500 + i), status: "ready", variants: [img(i, 160)] };
      const out: Obj = {
        ...it,
        variantCount: [24, 1, 0, 99_999][i % 4],
        minPrice: min,
        maxPrice: max,
        available: STOCKS[i % STOCKS.length],
        categoryPath: i % 4 === 2 ? [] : ["Đầm", "Đầm công sở dáng dài qua gối"],
        sizes: SIZES.slice(0, 2 + (i % 5)).map((size, s) => ({ size, available: STOCKS[(i + s) % STOCKS.length] })),
      };
      if (cover === undefined) delete out.cover;
      else out.cover = cover;
      return out;
    }),
  };
}

/** Số dư của mẫu SP_CODE theo đúng mã biến thể (khối Biến thể cộng các kho): âm, 0, sắp hết, rất lớn. */
function balances(body: Obj): Obj {
  return {
    ...body,
    items: COLORS.flatMap((color, c) =>
      SIZES.map((size, s) => {
        const i = c * SIZES.length + s;
        return {
          variantId: vid(i),
          sku: `${SP_CODE}-${String(c + 1)}-${size}`,
          barcode: "",
          productCode: SP_CODE,
          productName: HARD_TEXT_120,
          color,
          size,
          productStatus: "active",
          variantStatus: "active",
          onHand: 10,
          held: 0,
          available: STOCKS[i % STOCKS.length],
        };
      }),
    ),
  };
}

/** Quyền Sản phẩm bị bỏ khỏi /api/v1/me ở hồ sơ "khong-quyen": người xem không được tạo, sửa, nhập (nút Thêm, Nhập,
 * Lưu ẩn hay khóa như máy chủ thật). */
const SP_WRITE = new Set([...SUA, "catalog.import"]);

/** Quyền của /api/v1/me theo hồ sơ: "khong-quyen" thiếu quyền ghi Sản phẩm; hồ sơ khác đủ mọi quyền. */
export function meGrants(permissions: readonly string[], profile: ProfileName): string[] {
  // order.delete (Xóa đơn), catalog.cost.read (xem giá nhập): máy chủ chưa có trong hợp đồng (plan máy chủ Đơn hàng,
  // Sản phẩm); cấp ở bản giả để thử được.
  return profile === "khong-quyen"
    ? permissions.filter((p) => !SP_WRITE.has(p))
    : [...permissions, "order.delete", "catalog.cost.read"];
}

/** Kết quả kiểm của bản nhập Excel: "tron" có lỗi theo dòng (tên cột dài, cả tệp, cả dòng); "mot" hợp lệ, chờ áp dụng. */
function catalogImport(body: Obj, profile: ProfileName): Obj {
  if (profile === "mot") {
    return {
      ...body,
      status: "ready",
      summary: { models: 200, create: 312, update: 640, unchanged: 110 },
      errors: [],
      version: 3,
    };
  }
  return {
    ...body,
    status: "invalid",
    summary: { models: 0, create: 0, update: 0, unchanged: 0, errors: 37 },
    errors: [
      { code: "missing_column", row: 0, column: "Giá bán", message: 'Thiếu cột bắt buộc "Giá bán"' },
      { code: "sku_dup", row: 14, column: "SKU", message: `SKU ${SP_CODE}-1-XS trùng với dòng 9` },
      { code: "too_long", row: 402, column: "", message: HARD_TEXT_120 },
      { code: "bad_value", row: 99_999, column: HARD_NAME_60, message: "Giá trị không hợp lệ" },
    ],
    version: 3,
  };
}

/** Size của dòng danh sách ở hồ sơ thường: bộ sinh theo schema lặp một chuỗi ("Mẫu 1") nên thay bằng size thật. */
function realSizes(body: Obj): Obj {
  const items = Array.isArray(body.items) ? body.items : [];
  return {
    ...body,
    items: items.map((it: unknown, i) =>
      isObj(it) && Array.isArray(it.sizes)
        ? {
            ...it,
            sizes: SIZES.slice(0, 2 + (i % 4)).map((size, s) => ({ size, available: STOCKS[(i + s) % STOCKS.length] })),
          }
        : it,
    ),
  };
}

/** Sửa câu trả lời đã sinh cho đường của Sản phẩm; đường khác trả nguyên. Hồ sơ "tron" có dữ liệu khó riêng. */
export function patchSanPham(method: string, template: string, body: unknown, profile: ProfileName): unknown {
  if (method !== "GET" || !isObj(body)) return body;
  if (template === "/api/v1/catalog/imports/{id}" && (profile === "tron" || profile === "mot"))
    return catalogImport(body, profile);
  if (profile === "rong" && template === "/api/v1/catalog/products/counts")
    return {
      total: 0,
      draft: 0,
      active: 0,
      discontinued: 0,
      missingImage: 0,
      stock: { lowStock: 0, outOfStock: 0, shortage: 0 },
    };
  if (profile !== "tron") return template === "/api/v1/catalog/products" ? realSizes(body) : body;
  switch (template) {
    case "/api/v1/catalog/products":
      return listItems(body);
    case "/api/v1/catalog/products/{id}":
      return product(body);
    case "/api/v1/inventory/balances":
      return balances(body);
    default:
      return body;
  }
}
