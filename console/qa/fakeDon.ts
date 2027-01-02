// Đơn hàng giả cho hồ sơ "thuong" của dev:gia: đơn đủ mọi trạng thái, khách và SĐT bịa. Thêm, sửa, xác nhận, hủy, mở lại,
// gửi hãng, hãng đổi trạng thái (POST /gia/hang), nhận hoàn, trả hàng đều chạy được trong bộ nhớ, khởi động lại là về như đầu.
// Hồ sơ khác vẫn dùng bộ sinh theo schema.
import type { PaymentAttempt, ProductCover } from "../src/api/types.gen.ts";
import { PRODUCTS, stockOf } from "./fakeSanPhamList.ts";
import { checkCode, releaseCode, takeCode } from "./fakeKhuyenMai.ts";
import { caiDatDiem, congDiemDon, datTieuDiem, kiemTieuDiem } from "./fakeTichDiem.ts";
import { access, type OrderFacts, type OrderView } from "./fakeXemDuLieu.ts";
import { oldAreaOf, oldUnits } from "./oldAreas.ts";
import { staffIdOf } from "./quyenGia.ts";
import { DATE_BASES, STATUS_COLS, type DateBasis, type StatusCol } from "../src/shared/orderReport.ts";

type Obj = Record<string, unknown>;

const HOUR = 3_600_000;
const IMG = "https://pos.nvncdn.com/01693a-220244/ps/";
const GOODS = [
  ["Sơ mi dài tay linen nữ", "EA27.044-XANH-S", 409_000, "EA27-044-SM-DAI-TAY-LINEN-NU-XANH-S.jpg"],
  ["Sơ mi dài tay thô boi nữ", "EA27.043-BE-S", 379_000, "EA27-043-SM-DAI-TAY-THO-BOI-NU-BE-S.png"],
  ["Sơ mi dài tay tơ gấm nữ", "EA27.032-DO-S", 419_000, "EA27-032-SM-DAI-TAY-TO-GAM-NU-DO-S.png"],
  ["Sơ mi dài tay sợi tre nữ", "EA27.007-TRANG-S", 329_000, "EA27-007-SO-MI-DAI-TAY-SOI-TRE-NU-TRANG-S.png"],
  ["Sơ mi dài tay satin nữ", "EA27.038-DEN-S", 399_000, "EA27-038-SM-DAI-TAY-SATIN-NU-DEN-S.png"],
  ["Sơ mi dài tay thô boi thêu nữ", "EA27.039-HONG-S", 449_000, "EA27-039-SM-DAI-TAY-THO-BOI-THEU-NU-HONG-S.png"],
] as const;
const PEOPLE = [
  ["Trần Thị Bình", "0987112233", "25 Nguyễn Huệ", "Phường Sài Gòn", "TP Hồ Chí Minh"],
  ["Nguyễn Thị An", "0912345678", "Số 8 ngõ 12 Quang Trung", "Phường Hà Đông", "Hà Nội"],
  ["Lê Thu Cúc", "0905667788", "Tổ 4", "Phường Yên Thắng", "Ninh Bình"],
  ["Vũ Thị Hoa", "0966223344", "112 Lê Lợi", "Phường Thuận Hóa", "Huế"],
  ["Đặng Thu Lan", "0923445566", "Thôn Đông", "Xã Phù Cừ", "Hưng Yên"],
  ["Phạm Ngọc Dung", "0934556677", "40 Bạch Đằng", "Phường Hải Châu", "Đà Nẵng"],
  [
    "Công Tằng Tôn Nữ Huyền Trân Ngọc Anh",
    "0977889900",
    "Căn 1208 tòa S2.05 khu đô thị Vinhomes",
    "Phường Long Bình",
    "TP Hồ Chí Minh",
  ],
  ["Hoàng Mai", "0949001122", "15 Trần Phú", "Phường Nha Trang", "Khánh Hòa"],
] as const;
const SOURCES = ["Facebook", "Website", "Zalo", "Khách quen"];
/** Kênh bán của từng nguồn ở trên. */
const SOURCE_CHANNELS = ["facebook", "web", "manual", "manual"];
/** Bảng nguồn đơn giả, sửa được (fakeCaiDat). Đơn giả ban đầu trỏ vào các dòng đầu. */
export const SOURCE_ROWS = SOURCES.map((name, i) => ({
  id: `0195f3b2-0031-7000-8000-${String(i).padStart(12, "0")}`,
  name,
  active: true,
  position: i,
  version: 1,
}));
export const PAGES = [
  { id: "trang-1", name: "ELIMAZ Fanpage" },
  { id: "trang-2", name: "ELIMAZ Sale cuối mùa, đồ công sở nữ" },
];
export const WAREHOUSE = { id: "0195f3b2-0071-7000-8000-000000000000", code: "ELIMAZ", name: "ELIMAZ" };
// Cùng người với tài khoản giả (qa/quyenGia.ts), để giới hạn xem theo người tạo và người bán hàng thử được: chủ shop,
// Thủ kho, người nhóm bán hàng (?as=banhang) và một người tên dài.
const STAFF = [
  ["Quyên", 0],
  ["Trần Thị Thử Kho", 1],
  ["Ngô Thị Mô Phỏng", 10],
  ["Công Tằng Tôn Nữ Huyền Trân Ngọc Anh", 3],
] as const;
const PROVINCES = ["TP Hồ Chí Minh", "Hà Nội", "Ninh Bình", "Huế", "Hưng Yên", "Đà Nẵng", "Khánh Hòa"];
const WARDS: readonly string[][] = [
  [
    "Phường Sài Gòn",
    "Phường Long Bình",
    "Phường Bến Thành",
    "Phường Tân Định",
    "Phường Bình Thạnh",
    "Phường Gò Vấp",
    "Phường Cầu Ông Lãnh",
    "Phường Đức Nhuận",
    "Phường Cầu Kiệu",
    "Phường Phú Nhuận",
    "Xã Hóc Môn",
    "Xã Đông Thạnh",
    "Xã Xuân Thới Sơn",
    "Xã Bà Điểm",
    "Phường Vũng Tàu",
    "Phường Tam Thắng",
    "Phường Rạch Dừa",
    "Phường Phước Thắng",
    "Xã Long Sơn",
  ],
  [
    "Phường Hà Đông",
    "Phường Cầu Giấy",
    "Phường Hoàn Kiếm",
    "Phường Thanh Xuân",
    "Phường Ngọc Hà",
    "Phường Tây Hồ",
    "Phường Nghĩa Đô",
    "Phường Yên Hòa",
    "Phường Từ Liêm",
    "Phường Phú Diễn",
    "Phường Đại Mỗ",
    "Phường Xuân Phương",
    "Phường Tây Mỗ",
    "Phường Dương Nội",
  ],
  ["Phường Yên Thắng", "Phường Hoa Lư"],
  ["Phường Thuận Hóa", "Phường Vỹ Dạ"],
  ["Xã Phù Cừ", "Phường Phố Hiến"],
  ["Phường Hải Châu", "Phường Sơn Trà"],
  [
    "Phường Nha Trang",
    "Phường Cam Ranh",
    "Phường Đô Vinh",
    "Phường Bảo An",
    "Phường Phan Rang",
    "Phường Đông Hải",
    "Phường Ninh Chử",
    "Xã Phước Dinh",
  ],
];
const COLORS = ["Xanh", "Be", "Đỏ", "Trắng", "Đen", "Hồng"];
const SIZES = ["S", "M", "L"];
const LABELS =
  "new new new new new awaiting_customer awaiting_discount_approval out_of_stock draft confirmed confirmed confirmed awaiting_pickup awaiting_pickup packing packed sending shipping shipping shipping shipping delivery_failed delivery_failed cancel_requested returning returning_back returned cancelled:customer_changed_mind cancelled:out_of_stock cancelled:carrier cancelled:duplicate delivered delivered delivered delivered delivered".split(
    " ",
  );
const TOTAL = 128;
const GROUPS: Record<string, string[]> = {
  confirm: ["draft", "new", "awaiting_payment", "awaiting_discount_approval", "awaiting_customer", "out_of_stock"],
  pack: ["confirmed", "packing", "packed"],
  ship: ["sending", "awaiting_pickup", "shipping", "delivery_failed"],
  done: ["delivered"],
  returns: ["returning", "returned"],
  cancel: ["cancel_requested", "cancelled"],
};
const PENDING: Record<string, string> = {
  awaiting_customer: "awaiting_customer",
  out_of_stock: "out_of_stock",
  awaiting_discount_approval: "discount_approval",
  awaiting_payment: "awaiting_payment",
};
const SHIPPED = "sending awaiting_pickup shipping delivery_failed cancel_requested returning returned delivered".split(
  " ",
);
const ME = "0195f3b2-0000-7000-8000-000000000001";
const HOANG = { id: ME, name: "Quyên" };

const id = (kind: number, n: number) =>
  `0195f3b2-${kind.toString(16).padStart(4, "0")}-7000-8000-${n.toString(16).padStart(12, "0")}`;
const pick = <T>(list: readonly T[], n: number): T => {
  const v = list[n % list.length];
  if (v === undefined) throw new Error("danh sách mẫu rỗng");
  return v;
};
const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const num = (v: unknown, d = 0) => (typeof v === "number" ? v : d);
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const sum = (l: readonly number[]) => l.reduce((a, b) => a + b, 0);
/** Đơn web chờ khách chuyển khoản. */
const AWAITING = "awaiting_payment";
const statusOf = (label: string) =>
  ["draft", "new", "delivered", "returned", "cancelled", "cancel_requested"].includes(label)
    ? label
    : label in PENDING
      ? "new"
      : "confirmed";

let seq = 1000;
const nextId = (kind: number) => id(kind, ++seq);
const nowISO = () => new Date().toISOString();

// ---- Sản phẩm: mỗi mẫu 3 size; món cuối hết hàng để thử báo hết tồn.
interface Variant {
  id: string;
  sku: string;
  name: string;
  color: string;
  size: string;
  price: number;
  available: number;
  /** Vắng: bán được. */
  sellable?: boolean;
  /** Vắng: Đang bán. */
  saleStatus?: string;
  thumbnail: ProductCover | undefined;
}
const VARIANTS: Variant[] = GOODS.flatMap(([name, sku, price, file], g) =>
  SIZES.map((size, z) => ({
    id: id(0x22, g * 10 + z),
    sku: sku.replace(/-S$/u, `-${size}`),
    name,
    color: pick(COLORS, g),
    size,
    price,
    available: g === 5 && z === 2 ? 0 : 3 + ((g * 7 + z * 5) % 20),
    thumbnail: {
      imageId: id(0x20, g),
      status: "ready",
      variants: [{ width: 160, format: "jpeg", url: IMG + file }],
    },
  })),
);
/** Hàng của màn Sản phẩm (vừa thêm, vừa sửa cũng có), để lên đơn được. Giữ hàng cho đơn thì tăng Tạm giữ ở kho đầu. */
const catalogVariants = (): Variant[] =>
  PRODUCTS.flatMap((p) =>
    p.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      name: p.name,
      color: v.color,
      size: v.size,
      price: v.price,
      get available() {
        return sum(v.at.map((s) => s.available));
      },
      set available(n: number) {
        const change = this.available - n;
        v.at = v.at.map((s, i) => (i === 0 ? stockOf(s.onHand, s.inTransit, s.held + change, s.damaged) : s));
      },
      sellable: (p.status === "draft" || p.status === "active") && v.status === "active",
      saleStatus: p.status,
      thumbnail:
        p.photo === undefined || p.photo === ""
          ? undefined
          : { imageId: p.id, status: "ready", variants: [{ width: 160, format: "jpeg", url: p.photo }] },
    })),
  );
const variantOf = (vid: string) => VARIANTS.find((v) => v.id === vid) ?? catalogVariants().find((v) => v.id === vid);
const fullName = (v: Variant) => `${v.name} - ${v.color} - ${v.size}`;

function lineOf(v: Variant, qty: number, lineDiscount: number, itemId: string, position: number, price = v.price): Obj {
  return {
    id: itemId,
    position,
    variantId: v.id,
    sku: v.sku,
    name: fullName(v),
    qty,
    unitPrice: price,
    lineDiscount,
    netAmount: price * qty - lineDiscount,
    weightGrams: 200 + (position % 3) * 50,
    thumbnail: v.thumbnail,
  };
}

const STAFF_ROWS = STAFF.map(([name, n]) => ({ id: staffIdOf(n), name }));

// Danh mục của mẫu trên: ô lọc Danh mục của báo cáo Bán chạy. Con đứng dưới cha.
const category = (n: number, name: string, parent?: number) => ({
  id: id(0x24, n),
  ...(parent === undefined ? {} : { parentId: id(0x24, parent) }),
  name,
  slug: `danh-muc-${String(n)}`,
  depth: parent === undefined ? 1 : 2,
  position: n,
  status: "active",
  version: 1,
});
export const CATEGORIES = [
  category(0, "Áo sơ mi"),
  category(1, "Sơ mi tơ gấm, satin dáng công sở", 0),
  category(2, "Quần, chân váy"),
  category(3, "Đầm"),
];
/** Mẫu thứ g (theo GOODS) thuộc danh mục nào. */
const GOODS_CATEGORY = [0, 0, 1, 0, 1, 0];
/** Bán tại quầy (qa/fakeQuay.ts): tên, giá và số bán được của một món; `take` trừ thẳng tồn khi hóa đơn lưu xong, số âm là nhập lại khi khách trả. */
export function quayVariant(vid: string):
  | {
      sku: string;
      name: string;
      color: string;
      size: string;
      cover: ProductCover | undefined;
      price: number;
      available: number;
      take: (qty: number) => void;
    }
  | undefined {
  const v = variantOf(vid);
  if (v === undefined) return undefined;
  return {
    sku: v.sku,
    name: v.name,
    color: v.color,
    size: v.size,
    cover: v.thumbnail,
    price: v.price,
    available: v.available,
    take: (qty) => {
      v.available -= qty;
    },
  };
}
/** Máy chủ từ chối món không có trong shop (phí ship gợi ý). */
export const hasVariant = (vid: string) => variantOf(vid) !== undefined;
const productIdOf = (vid: string) => id(0x23, Math.floor(VARIANTS.findIndex((v) => v.id === vid) / SIZES.length));

/** Hàng của đơn giả cho báo cáo Bán chạy: tìm được ở ô Sản phẩm, mở được theo mã mẫu. */
export function reportGoods() {
  return VARIANTS.map((v, i) => ({
    productId: productIdOf(v.id),
    categoryId: id(0x24, GOODS_CATEGORY[Math.floor(i / SIZES.length)] ?? 0),
    sku: v.sku,
    productName: v.name,
    color: v.color,
    size: v.size,
    price: v.price,
    available: v.available,
    thumbnail: IMG + (GOODS[Math.floor(i / SIZES.length)]?.[3] ?? ""),
  }));
}

// ---- Khách
interface Person {
  id: string;
  code: string;
  name: string;
  phone: string;
  address: Obj;
  delivered: number;
  returned: number;
}
export const PEOPLE_ROWS: Person[] = PEOPLE.map(([name, phone, line, wardName, provinceName], i) => ({
  id: id(0x11, i),
  code: `KH${String(1000 + i)}`,
  name,
  phone,
  address: {
    name,
    phone,
    line,
    wardName,
    provinceName,
    provinceCode: `T${String(PROVINCES.indexOf(provinceName))}`,
    wardCode: `T${String(PROVINCES.indexOf(provinceName))}X${String(WARDS[PROVINCES.indexOf(provinceName)]?.indexOf(wardName) ?? 0)}`,
  },
  delivered: i % 3 === 0 ? 0 : (i % 5) + 1,
  returned: i % 8 === 3 ? 3 : 0,
}));
const statsOf = (p: Person) => ({
  orderCount: p.delivered + p.returned,
  deliveredCount: p.delivered,
  returnedCount: p.returned,
  totalSpent: p.delivered * 412_000,
  returnRateBp: p.returned === 0 ? 0 : Math.round((p.returned / (p.returned + p.delivered)) * 10_000),
});

// ---- Đơn
interface Row {
  order: Obj;
  label: string;
  timeline: Obj[];
  shipment: Obj | undefined;
  /** Trạng thái trước khi báo hãng hủy, để quay về khi hãng từ chối. */
  before?: string;
  /** Tiền chuyển khoản do Hệ thống ghi. */
  systemPaid?: number;
}

function money(o: Obj): void {
  const items = objs(o.items);
  const subtotal = sum(items.map((x) => num(x.unitPrice) * num(x.qty)));
  const cut = num(o.orderDiscount) + num(o.couponDiscount) + num(o.pointsDiscount);
  const discount = sum(items.map((x) => num(x.lineDiscount))) + cut;
  const grandTotal = subtotal - discount + num(o.shippingFee);
  // Giảm cả đơn và mã giảm chia về từng món như máy chủ (pricing.Compute): netAmount là căn cứ tiền trả lại khách.
  const bases = items.map((x) => num(x.unitPrice) * num(x.qty) - num(x.lineDiscount));
  let left = cut;
  let base = sum(bases);
  items.forEach((x, i) => {
    const own = bases[i] ?? 0;
    const share = base === 0 ? 0 : Math.floor((left * own) / base);
    Object.assign(x, { netAmount: own - share, allocatedOrderDiscount: share });
    left -= share;
    base -= own;
  });
  Object.assign(o, { subtotal, discountTotal: discount, grandTotal, codAmount: grandTotal - num(o.prepaidTotal) });
}

function scope(on: boolean): Obj {
  return {
    lines: on,
    discounts: on,
    coupon: on,
    address: on,
    shipping: on,
    carrierNote: on,
    careBy: true,
    trafficSource: true,
  };
}

function newShipment(o: Obj, n: number, status: string, at: string): Obj {
  return {
    id: id(0x12, n),
    orderId: o.id,
    code: `VD${String(9_000 + n)}`,
    carrierKey: "spx",
    carrierAccountId: id(0x32, 0),
    accountName: "SPX Express",
    mode: "api",
    trackingCode: `SPXVN06${String(120_340_000 + n * 7_919)}`,
    status,
    service: "SPX Tiêu chuẩn",
    codAmount: o.codAmount,
    fee: 22_500 + (n % 3) * 4_000,
    weightGrams: 350,
    createdAt: at,
    lastCarrierEventAt: at,
    createState: "created",
    returnByMessage: true,
    // Mã bịa đúng dạng, chỉ để xem bố cục phiếu gửi.
    sortCode: `HN-${String((n % 9) + 1)}0-B0${String((n % 5) + 1)}`,
    returnSortCode: "HN-10-A01",
  };
}

/** Các lần hãng báo trạng thái tới trạng thái đang có, mới nhất trước. */
const PATHS: Readonly<Record<string, readonly string[]>> = {
  awaiting_pickup: [],
  shipping: ["shipping"],
  delivery_failed: ["shipping", "delivery_failed"],
  delivered: ["shipping", "delivery_failed", "shipping", "delivered"],
  returning: ["shipping", "delivery_failed", "returning"],
  returned: ["shipping", "delivery_failed", "returning", "returned"],
  cancel_requested: ["shipping", "cancel_requested"],
  cancelled: ["cancelled"],
};
function shipSteps(s: Obj | undefined, step: (h: number) => string): Obj[] {
  if (s === undefined || s.createState === "unknown") return [];
  const path = PATHS[str(s.status)] ?? [];
  const item = (status: string, k: number, by: Obj) => ({
    at: step(0.5 + k * 0.9),
    kind: "shipment",
    refId: id(0x43, Number(str(s.code).slice(2)) * 10 + k),
    summary: { shipmentCode: str(s.code), status },
    ...by,
  });
  return [
    ...path.map((x, k) => item(x, k + 1, { actorType: "carrier" })).reverse(),
    {
      ...item("awaiting_pickup", 0, { actor: pick(STAFF_ROWS, 0), actorType: "staff" }),
      summary: { shipmentCode: str(s.code), carrierKey: str(s.carrierKey), step: "created", status: "awaiting_pickup" },
    },
  ];
}

/** `done`: đơn đã giao, tạo lúc đó; không có thì trạng thái và giờ tạo theo thứ tự của đơn. */
function buildRow(i: number, now: number, done?: string): Row {
  const raw = done === undefined ? pick(LABELS, i) : "delivered";
  const [first = "", reason] = raw.split(":");
  const back = first === "returning_back";
  const label = back ? "returning" : first;
  const p = pick(PEOPLE_ROWS, i * 3 + 1);
  const at = done ?? new Date(now - (i < 6 ? i * 0.6 + 0.2 : i * 5) * HOUR).toISOString();
  const lines = i % 7 === 0 ? 4 : i % 3 === 0 ? 2 : 1;
  const items = Array.from({ length: lines }, (_, k) => {
    const v = pick(VARIANTS, (i + k) * 4);
    return lineOf(v, i % 5 === 0 && k === 0 ? 2 : 1, (i + k) % 4 === 2 ? 40_000 : 0, id(0x21, i * 10 + k), k);
  });
  const goods = sum(items.map((x) => num(x.netAmount)));
  const channel = pick(SOURCE_CHANNELS, i % SOURCES.length);
  const care = label === "new" && i > 1 ? undefined : pick(STAFF_ROWS, i);
  const status = statusOf(label);
  const order: Obj = {
    id: id(0x10, i),
    code: `DH${String(26_004_812 - i * 3)}`,
    version: 1,
    label,
    ...(label === "sending" ? { labelBefore: "confirmed" } : {}),
    ...(label === "cancel_requested" ? { labelBefore: "shipping" } : {}),
    status,
    ...(label in PENDING ? { pendingReason: PENDING[label] } : {}),
    ...(label === "cancelled"
      ? { cancelReason: reason === "carrier" ? "other" : reason, cancelledViaCarrier: reason === "carrier" }
      : {}),
    customerId: p.id,
    createdAt: at,
    channel,
    ...(i % SOURCES.length === 0 ? { pageId: pick(PAGES, i % 8 === 0 ? 0 : 1).id } : {}),
    warehouseId: WAREHOUSE.id,
    trafficSourceId: id(0x31, i % SOURCES.length),
    ...(care === undefined ? {} : { careBy: care }),
    // Đơn website không có người tạo.
    ...(channel === "web" ? {} : { createdBy: pick(STAFF_ROWS, i + 1 + Math.floor(i / SOURCES.length)) }),
    packingStatus: label === "packed" ? "packed" : label === "packing" ? "picking" : "none",
    shippingFee: goods >= 500_000 ? 0 : 30_000,
    orderDiscount: label === "awaiting_discount_approval" ? 180_000 : 0,
    couponDiscount: i % 4 === 1 ? 50_000 : 0,
    ...(i % 4 === 1 ? { couponCode: "CHAO50" } : {}),
    items,
    addressComplete: label !== "draft",
    shipAddress: label === "draft" ? { name: p.name, phone: p.phone, line: "" } : p.address,
    ...(i % 4 === 0 ? { carrierNote: "Gọi trước 30 phút, giao giờ hành chính" } : {}),
    customer: { id: p.id, rootId: p.id, code: p.code, fullName: p.name, stats: statsOf(p) },
    returns: [],
  };
  money(order);
  order.prepaidTotal = i % 6 === 2 ? 100_000 : i % 9 === 4 ? order.grandTotal : 0;
  order.prepaid = { deposit: 0, bankTransfer: order.prepaidTotal };
  money(order);
  const shipped = SHIPPED.includes(label) || reason === "carrier";
  const shipStatus = back ? "returned" : label === "sending" ? "creating" : label;
  const shipment = shipped ? newShipment(order, i, shipStatus, at) : undefined;
  if (shipment !== undefined) {
    order.currentShipmentId = shipment.id;
    if (label === "sending") Object.assign(shipment, { createState: "unknown", trackingCode: undefined });
    if (label === "delivery_failed") shipment.stuckSince = new Date(now - 50 * HOUR).toISOString();
  }
  const step = (h: number) => new Date(Math.min(Date.parse(at) + h * HOUR, now)).toISOString();
  const who = care === undefined ? { actorType: "system" } : { actor: care, actorType: "staff" };
  return {
    label,
    order,
    shipment,
    timeline: [
      ...shipSteps(shipment, step),
      ...(i % 2 === 0
        ? [
            {
              at: step(0.4),
              kind: "note",
              refId: id(0x41, i),
              note: "Khách hẹn chiều gọi lại, muốn đổi sang size M nếu còn",
              actor: pick(STAFF_ROWS, 0),
              actorType: "staff",
            },
          ]
        : []),
      ...(status === "new" || status === "draft"
        ? []
        : [
            {
              at: step(0.3),
              kind: "status",
              refId: id(0x42, i),
              summary: {
                from: "new",
                to: shipped ? "confirmed" : status,
                ...(reason === undefined || reason === "carrier" ? {} : { reason }),
              },
              ...who,
            },
          ]),
      { at, kind: "status", refId: id(0x40, i), summary: { to: "new" }, actorType: "system" },
    ],
  };
}

/** Đơn website dựng riêng: không phí, không giảm giá, chưa thu tiền, chưa gửi hãng. */
const WEB_ORDER = {
  shippingFee: 0,
  orderDiscount: 0,
  couponDiscount: 0,
  couponCode: undefined,
  prepaidTotal: 0,
  channel: "web",
  currentShipmentId: undefined,
};

/** Đơn của CTV giả (fakeCtv): không nằm trong danh sách đơn; mở được theo mã nội bộ, và tìm được lúc gắn đơn cho CTV. */
const CTV_ORDERS: Row[] = [];

export function seedCtvOrder(
  n: number,
  code: string,
  at: string,
  label: "shipping" | "delivered",
  lines: readonly { name: string; sku: string; qty: number; price: number }[],
  buyer?: string,
): { orderId: string; itemIds: string[] } {
  const row = buildRow(100 + n, Date.now(), at);
  const orderId = id(0x1f, n);
  const items = lines.map((l, k) => {
    const base = pick(VARIANTS, n + k);
    const v = { ...base, sku: l.sku, price: l.price };
    return { ...lineOf(v, l.qty, 0, id(0x2f, n * 10 + k), k), name: l.name };
  });
  Object.assign(row.order, {
    id: orderId,
    code,
    items,
    ...WEB_ORDER,
  });
  if (buyer !== undefined) {
    row.order.customer = { ...obj(row.order.customer), fullName: buyer };
    row.order.shipAddress = { ...obj(row.order.shipAddress), name: buyer };
  }
  money(row.order);
  row.label = label;
  Object.assign(row.order, { label, status: statusOf(label) });
  row.shipment = undefined;
  row.timeline = [{ at, kind: "status", refId: id(0x4f, n), summary: { to: "new" }, actorType: "system" }];
  CTV_ORDERS.push(row);
  return { orderId, itemIds: items.map((x) => String((x as Obj).id)) };
}

// ---- Đơn web trả bằng chuyển khoản (fakeThanhToan giữ lượt thanh toán, ở đây chỉ đổi đơn).
const SYSTEM = { actor: undefined, actorType: "system" };
/** Lượt thanh toán của đơn, do fakeThanhToan giữ. */
let attemptOf: (orderId: string) => PaymentAttempt | undefined = () => undefined;
export const setPayAttempts = (read: typeof attemptOf) => {
  attemptOf = read;
};
const payRow = (orderId: string) => ROWS.find((r) => r.order.id === orderId);

/** Thêm một đơn web đang chờ chuyển khoản; `who`: thứ tự khách trong PEOPLE; `goods`: [thứ tự biến thể, giá]. */
export function seedPayOrder(
  n: number,
  at: string,
  who: number,
  goods: readonly (readonly [number, number])[],
  /** Đơn nhân viên lên: nhãn của đơn, tiền khách đã trả trước. */
  staff?: { label: string; prepaid?: number },
) {
  const row = buildRow(300 + n, Date.now(), at);
  const p = pick(PEOPLE_ROWS, who);
  Object.assign(row.order, {
    id: id(0x10, 90_000 + n),
    code: `DH${String(26_009_000 + n)}`,
    items: goods.map(([v, price], k) => lineOf(pick(VARIANTS, v), 1, 0, id(0x21, 50_000 + n * 10 + k), k, price)),
    ...WEB_ORDER,
    prepaid: { deposit: 0, bankTransfer: 0 },
    trafficSourceId: id(0x31, 1),
    careBy: undefined,
    createdBy: undefined,
    pageId: undefined,
    carrierNote: undefined,
    customerId: p.id,
    shipAddress: p.address,
    customer: { id: p.id, rootId: p.id, code: p.code, fullName: p.name, stats: statsOf(p) },
    label: AWAITING,
    status: "new",
    pendingReason: AWAITING,
  });
  row.label = AWAITING;
  row.shipment = undefined;
  row.timeline = [{ at, kind: "status", refId: id(0x40, 90_000 + n), summary: { to: "new" }, actorType: "system" }];
  if (staff !== undefined) {
    const by = pick(STAFF_ROWS, n);
    const bankTransfer = staff.prepaid ?? 0;
    row.label = staff.label;
    row.timeline = row.timeline.map((t) => ({ ...t, actor: by, actorType: "staff" }));
    Object.assign(row.order, {
      channel: "facebook",
      trafficSourceId: id(0x31, 0),
      careBy: by,
      createdBy: by,
      prepaid: { deposit: 0, bankTransfer },
      prepaidTotal: bankTransfer,
      label: staff.label,
      status: statusOf(staff.label),
      pendingReason: PENDING[staff.label],
    });
  }
  money(row.order);
  ROWS.push(row);
  ROWS.sort((a, b) => str(b.order.createdAt).localeCompare(str(a.order.createdAt)));
  return { id: str(row.order.id), code: str(row.order.code), amount: num(row.order.codAmount) };
}

/** Đơn còn chờ khách chuyển khoản không; đã hủy, đã xóa thì không. */
export const awaitsPayment = (orderId: string) => payRow(orderId)?.label === AWAITING;
/** Đơn nhân viên lên còn thu bao nhiêu; null: không tạo link được (đã gửi hãng, đã đóng, đã trả đủ, đã xóa). */
export function linkableAmount(orderId: string): number | null {
  const r = payRow(orderId);
  const ok = [
    "new",
    "awaiting_discount_approval",
    "awaiting_customer",
    "out_of_stock",
    "confirmed",
    "packing",
    "packed",
  ].includes(r?.label ?? "");
  const due = num(r?.order.codAmount);
  return ok && r?.shipment === undefined && due > 0 ? due : null;
}
export const orderCode = (orderId: string) => str(payRow(orderId)?.order.code);
/** Ghi lịch trình đơn; không có `who` là Hệ thống. */
export function noteOrder(orderId: string, note: string, staff = false) {
  const r = payRow(orderId);
  if (r !== undefined) log(r, { kind: "note", note, ...(staff ? {} : SYSTEM) });
}
/** Đơn có sẵn của bản giả, để dựng giao dịch ngân hàng khớp với đơn thật sự mở được. */
export const payFacts = () =>
  ROWS.map((r) => ({
    id: str(r.order.id),
    code: str(r.order.code),
    label: r.label,
    payer: str(obj(r.order.customer).fullName),
    banked: num(obj(r.order.prepaid).bankTransfer),
    due: num(r.order.codAmount),
    total: num(r.order.grandTotal),
    shipped: r.shipment !== undefined,
    at: str(r.order.createdAt),
  }));
export const orderVersion = (orderId: string) => num(payRow(orderId)?.order.version);

/** Hệ thống ghi phiếu thu. Đơn đang chờ mà trả đủ thì sang tab Xác nhận; trả thiếu thì vẫn chờ. */
function payOrder(orderId: string, amount: number, at = nowISO()) {
  const r = payRow(orderId);
  if (r === undefined) return;
  const had = obj(r.order.prepaid);
  const [from, to] = [num(had.bankTransfer), num(had.bankTransfer) + amount];
  Object.assign(r.order, { prepaid: { ...had, bankTransfer: to }, prepaidTotal: num(r.order.prepaidTotal) + amount });
  r.systemPaid = (r.systemPaid ?? 0) + amount;
  money(r.order);
  relabel(r, r.label === AWAITING && num(r.order.codAmount) === 0 ? "new" : r.label);
  const summary = { method: "bank_transfer", amount: String(amount), from: String(from), to: String(to) };
  log(r, { at, kind: "payment", summary, ...SYSTEM });
}

/** Khoản phải hoàn máy tự mở khi tiền về không dùng được cho đơn. */
export function openPayDebt(orderId: string, source: "order_cancel" | "order_excess", amount: number) {
  const r = payRow(orderId);
  if (r !== undefined) addDebt(r, source, amount);
}
export const hasOpenDebt = (orderId: string) => DEBTS.some((d) => d.orderId === orderId && d.status === "open");
/** Phần khách trả thừa của đơn: số còn phải hoàn, và đã trả xong chưa. undefined: đơn chưa có khoản nào. */
export function excessDebt(orderId: string): { left: number; repaid: boolean } | undefined {
  const d = DEBTS.find((x) => x.orderId === orderId && x.source === "order_excess");
  if (d === undefined) return undefined;
  return { left: d.status === "open" ? num(d.amount) - num(d.paidAmount) : 0, repaid: d.status === "paid" };
}

/** Tiền ghi vào đơn đang mở: đủ phần còn thu thì phần thừa thành khoản phải hoàn. Trả số đơn còn thu trước đó. */
export function applyPay(orderId: string, amount: number, at = nowISO()): number {
  const due = num(payRow(orderId)?.order.codAmount);
  payOrder(orderId, Math.min(due, amount), at);
  openPayDebt(orderId, "order_excess", amount - due);
  return due;
}

/** Trả nốt phần đơn còn thu; trả về số đó. */
export const payRest = (orderId: string, at?: string) => applyPay(orderId, num(payRow(orderId)?.order.codAmount), at);

/** Các món của đơn, để thử ca hết hàng. */
export const orderVariants = (orderId: string) => objs(payRow(orderId)?.order.items).map((l) => str(l.variantId));
/** Khôi phục đơn đã hủy kèm tiền vừa về. */
export function restorePayOrder(orderId: string, amount: number): boolean {
  const r = payRow(orderId);
  if (r?.label !== "cancelled") return false;
  for (const d of DEBTS)
    if (d.orderId === orderId && d.source === "order_cancel" && d.status === "open")
      Object.assign(d, { status: "waived", waiveReason: "order_reopened", version: num(d.version) + 1 });
  hold(r, 1);
  logStatus(r, "cancelled", "confirmed", { reason: "reopened" });
  relabel(r, "confirmed", { cancelReason: undefined, cancelKind: undefined });
  // 0: tiền đã nằm trong đơn từ trước (chuyển thiếu), không ghi thêm phiếu thu.
  if (amount > 0) applyPay(orderId, amount);
  return true;
}

/** Quá hạn: Hệ thống hủy đơn, nhả hàng. */
export function expirePayOrder(orderId: string, at = nowISO()) {
  const r = payRow(orderId);
  if (r === undefined) return;
  hold(r, -1);
  relabel(r, "cancelled", { cancelReason: "payment_timeout", cancelKind: "system" });
  logStatus(r, "new", "cancelled", { reason: "payment_timeout" }, { at, ...SYSTEM });
}

/** Khách đổi sang trả khi nhận hàng: đơn hết chờ, thu hộ đủ. */
export function payOrderToCod(orderId: string) {
  const r = payRow(orderId);
  if (r === undefined) return undefined;
  log(r, { kind: "note", note: "Chuyển sang COD" });
  return relabel(r, "new");
}

/** Phiếu thu của đơn, mới nhất trước; phiếu của Hệ thống không có người ghi. */
function paymentsOf(r: Row): Obj[] {
  const p = obj(r.order.prepaid);
  const system = r.systemPaid ?? 0;
  return [
    { method: "bank_transfer", amount: system },
    { method: "bank_transfer", amount: num(p.bankTransfer) - system, actor: HOANG },
    { method: "deposit", amount: num(p.deposit), actor: HOANG },
  ].flatMap((x, k) =>
    x.amount === 0
      ? []
      : [
          {
            id: id(0x63, Number.parseInt(str(r.order.id).slice(-12), 16) * 10 + k),
            orderId: r.order.id,
            receivedAt: r.order.createdAt,
            createdAt: r.order.createdAt,
            ...x,
          },
        ],
  );
}

/** Đơn bất kỳ của bản giả, đủ để gắn CTV: kênh, lúc đặt, từng món. */
export function orderFacts(orderId: string) {
  const o = [...ROWS, ...CTV_ORDERS].find((r) => r.order.id === orderId)?.order;
  if (o === undefined) return undefined;
  return {
    code: str(o.code),
    channel: str(o.channel),
    status: str(o.status),
    createdAt: str(o.createdAt),
    lines: objs(o.items).map((x) => ({
      id: str(x.id),
      name: str(x.name),
      sku: str(x.sku),
      qty: num(x.qty),
      eligible: num(x.netAmount),
    })),
  };
}

/** Hãng báo đã giao. */
export function deliverCtvOrder(orderId: string) {
  const row = CTV_ORDERS.find((r) => r.order.id === orderId);
  if (row === undefined) return;
  row.label = "delivered";
  Object.assign(row.order, { label: "delivered", status: statusOf("delivered") });
}

const START = Date.now();
const ROWS = Array.from({ length: TOTAL }, (_, i) => buildRow(i, START));

const cancelKind = (o: Obj) =>
  typeof o.cancelKind === "string"
    ? o.cancelKind
    : o.cancelledViaCarrier === true
      ? "carrier"
      : o.cancelReason === "out_of_stock"
        ? "out_of_stock"
        : o.cancelReason === "duplicate" || o.cancelReason === "payment_timeout"
          ? "system"
          : "customer";

function itemOf(r: Row): Obj {
  const o = r.order;
  const c = obj(o.customer);
  const stats = obj(c.stats);
  const items = objs(o.items);
  const s = r.shipment;
  return {
    id: o.id,
    code: o.code,
    label: r.label,
    labelBefore: o.labelBefore,
    kind: o.kind,
    sourceOrderId: o.sourceOrderId,
    sourceOrderCode: o.sourceOrderCode,
    collectAmount: o.collectAmount,
    status: o.status,
    pendingReason: o.pendingReason,
    cancelReason: o.cancelReason,
    cancelledViaCarrier: o.cancelledViaCarrier,
    ...(r.label === "cancelled" ? { cancelKind: cancelKind(o) } : {}),
    customerId: o.customerId,
    customerName: c.fullName,
    customerDeliveredCount: stats.deliveredCount,
    customerReturnedCount: stats.returnedCount,
    customerOftenReturns: num(stats.returnedCount) > 0,
    shipPhone: obj(o.shipAddress).phone,
    grandTotal: o.grandTotal,
    codAmount: o.codAmount,
    itemCount: sum(items.map((x) => num(x.qty))),
    lineCount: items.length,
    thumbnails: items.slice(0, 2).map((x) => x.thumbnail),
    trafficSourceId: o.trafficSourceId,
    careBy: o.careBy,
    createdAt: o.createdAt,
    channel: o.channel,
    duplicateSuspect: suspect(r),
    packingStatus: o.packingStatus,
    ...(s === undefined
      ? {}
      : { shipment: { id: s.id, code: s.code, carrierKey: "spx", trackingCode: s.trackingCode, status: s.status } }),
    lines: items.map((x) => ({
      name: x.name,
      sku: x.sku,
      qty: x.qty,
      unitPrice: x.unitPrice,
      lineDiscount: x.lineDiscount,
      thumbnail: x.thumbnail,
    })),
    discountTotal: o.discountTotal,
    shipAddress: o.shipAddress,
    carrierNote: o.carrierNote,
    ...(r.label === AWAITING ? { paymentExpiresAt: attemptOf(str(o.id))?.expiresAt } : {}),
  };
}

function relabel(r: Row, label: string, extra: Obj = {}): Obj {
  // Đơn sang chờ hãng trả lời (đang gửi, đã báo hủy) thì nhớ nhãn trước đó để màn vẫn hiện tên trạng thái của Nhanh.
  const waiting = label === "sending" || label === "cancel_requested";
  const labelBefore = waiting ? (r.label === label ? r.order.labelBefore : r.label) : undefined;
  r.label = label;
  Object.assign(r.order, { label, labelBefore, status: statusOf(label), pendingReason: PENDING[label], ...extra });
  r.order.version = num(r.order.version) + 1;
  const who = { id: str(r.order.id), code: str(r.order.code) };
  // Điểm (plan tích điểm, việc 5): hủy đơn trả lại điểm đã tiêu, giao thành công thì cộng điểm.
  if (label === "delivered" && r.order.pointsEarned === undefined) {
    const net = sum(objs(r.order.items).map((x) => num(x.netAmount)));
    r.order.pointsEarned = congDiemDon(str(r.order.customerId), who, net);
  }
  if (label === "cancelled") {
    datTieuDiem(str(r.order.customerId), who, num(r.order.pointsRedeemed), 0);
    Object.assign(r.order, { pointsRedeemed: 0, pointsDiscount: 0 });
    money(r.order);
    releaseCode(r.order);
    addDebt(r, "order_cancel", num(r.order.prepaidTotal));
  }
  return orderOut(r);
}
const orderOut = (r: Row): Obj => ({
  ...r.order,
  label: r.label,
  editScope: scope(!SHIPPED.includes(r.label) && !(r.label === "cancelled" && r.shipment !== undefined)),
});
const log = (r: Row, entry: Obj) => {
  r.timeline.unshift({ at: nowISO(), refId: nextId(0x50), actor: HOANG, actorType: "staff", ...entry });
};
const logStatus = (r: Row, from: string, to: string, extra: Obj = {}, by: Obj = {}) => {
  log(r, { kind: "status", summary: { from: statusOf(from), to: statusOf(to), ...extra }, ...by });
};
const CARRIER = { actor: undefined, actorType: "carrier" };

/** Tìm không phân biệt hoa thường và dấu, như máy chủ. */
export const fold = (t: string) =>
  t.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gu, "d").replace(/Đ/gu, "d").toLowerCase();

const inStep = (r: Row, step: string) =>
  step === "to_send" ? r.label === "confirmed" : step === "to_pickup" ? r.label === "packed" : r.label === "packing";

/** Nhóm trạng thái của khối Đơn hàng ở Tổng quan, khớp orderview.StatusGroupOf của PR TQ-2. */
const STATUS_GROUPS: Readonly<Record<string, readonly string[]>> = {
  new: ["new", "awaiting_payment", "awaiting_discount_approval"],
  packing: ["confirmed", "packing", "packed", "sending"],
  shipping: ["awaiting_pickup", "shipping"],
  cancelled_returned: ["returning", "cancelled", "returned"],
};
function inGroup(r: Row, group: string): boolean {
  const label = r.label === "cancel_requested" ? str(r.order.labelBefore, "shipping") : r.label;
  if (label === "cancelled" && cancelKind(r.order) === "out_of_stock") return false;
  return STATUS_GROUPS[group]?.includes(label) === true;
}
const typeOf = (o: Obj) => (o.kind === "customer_return" ? "customer_return" : "ship");
// ---- Số của báo cáo trạng thái, kênh bán: tính từ chính các đơn này, cùng một điều kiện với danh sách đơn.
/** Cột trạng thái của đơn; đang gửi hãng hay đang yêu cầu hủy thì tính ở nhãn trước đó. */
function statusColOf(r: Row): StatusCol {
  const label = ["sending", "cancel_requested"].includes(r.label) ? str(r.order.labelBefore, "confirmed") : r.label;
  if (label === "cancelled") {
    const kind = cancelKind(r.order);
    return STATUS_COLS.find((c) => c === `cancel_${kind}`) ?? "out_of_stock";
  }
  if (label === "awaiting_customer") return "awaiting";
  if (label === "delivery_failed") return "failed";
  return STATUS_COLS.find((c) => c === label) ?? "new";
}
const vnDay = (at: string) => (at === "" ? "" : new Date(Date.parse(at) + 7 * HOUR).toISOString().slice(0, 10));

function factOf(r: Row) {
  const o = r.order;
  const done = r.timeline.find((t) => t.kind === "shipment" && obj(t.summary).status === "delivered");
  return {
    col: statusColOf(r),
    days: {
      created: vnDay(str(o.createdAt)),
      handed_over: vnDay(str(r.shipment?.createdAt)),
      delivered: vnDay(str(done?.at)),
    },
    amount: num(o.subtotal) - num(o.discountTotal),
    discount: num(o.discountTotal),
    warehouseId: str(o.warehouseId),
    careBy: str(obj(o.careBy).id),
    careName: str(obj(o.careBy).name),
    sourceId: str(o.trafficSourceId),
    sourceName: SOURCE_ROWS.find((s) => s.id === o.trafficSourceId)?.name ?? "Không rõ nguồn",
    channel: str(o.channel),
    pageId: str(o.pageId),
  };
}
export type ReportFact = ReturnType<typeof factOf>;

/** Đơn báo cáo tính: đơn chuyển hàng (không tính đơn trả); đơn đã xóa không còn trong ROWS. */
export const reportFacts = (): ReportFact[] => ROWS.filter((r) => r.order.kind === undefined).map(factOf);

export function inPeriod(x: ReportFact, basis: DateBasis, from: string, to: string): boolean {
  const day = x.days[basis];
  return day !== "" && day >= from && day <= to;
}

function inReport(r: Row, q: URLSearchParams): boolean {
  const cols = q.getAll("reportColumn");
  if (cols.length === 0) return true;
  if (r.order.kind !== undefined) return false;
  const x = factOf(r);
  const basis = DATE_BASES.find((b) => b === q.get("dateBasis")) ?? "created";
  const page = q.get("pageId");
  return (
    cols.includes(x.col) &&
    inPeriod(x, basis, q.get("reportFrom") ?? "", q.get("reportTo") ?? "9999") &&
    (q.get("unassigned") !== "true" || x.careBy === "") &&
    (q.get("noTrafficSource") !== "true" || x.sourceId === "") &&
    (page === null || x.pageId === page)
  );
}

/** Người đang gọi và phạm vi xem đơn của họ (PQ-5). */
export interface Viewer {
  userId: string;
  view: OrderView;
}
const EVERYTHING: Viewer = { userId: ME, view: {} };

const factsOf = (o: Obj): OrderFacts => ({
  createdBy: str(obj(o.createdBy).id),
  careBy: str(obj(o.careBy).id),
  createdAt: Date.parse(str(o.createdAt)),
  warehouseId: str(o.warehouseId),
});
const listed = (o: Obj, viewer: Viewer) => access(factsOf(o), viewer.view) === "full";
/** Đơn được gọi tên trong một yêu cầu: null là làm được; ngoài phạm vi thì 403, chỉ đọc thì GET vẫn qua. */
function denied(r: Row | undefined, viewer: Viewer, method: string): Reply | null {
  if (r === undefined) return null;
  const a = access(factsOf(r.order), viewer.view);
  return a === "full" || (a === "read" && method === "GET") ? null : err(403, "forbidden");
}

function match(q: URLSearchParams, viewer: Viewer) {
  const from = Date.parse(q.get("createdFrom") ?? "1970-01-01");
  const to = Date.parse(q.get("createdTo") ?? "2100-01-01");
  const text = fold(q.get("q") ?? "").replace(/\s/gu, "");
  const sources = q.getAll("trafficSourceId");
  const care = q.get("careBy");
  const customer = q.get("customerId");
  const carrier = q.get("carrierKey");
  const tracking = (q.get("trackingCode") ?? "").trim().toUpperCase();
  const variant = q.get("variantId");
  const group = q.get("statusGroup");
  const type = q.get("orderType");
  const warehouse = q.get("warehouseId");
  const channels = q.getAll("channel");
  // Ô chọn đơn khi gắn CTV (chỉ đơn website) tìm được cả đơn của CTV giả.
  const rows = text !== "" && channels.length === 1 && channels[0] === "web" ? [...CTV_ORDERS, ...ROWS] : ROWS;
  return rows.filter((r) => {
    const o = r.order;
    const at = Date.parse(str(o.createdAt));
    const hay = fold(`${str(o.code)} ${str(obj(o.shipAddress).phone)} ${str(obj(o.customer).fullName)}`);
    return (
      listed(o, viewer) &&
      at >= from &&
      at < to &&
      hay.replace(/\s/gu, "").includes(text) &&
      (sources.length === 0 || sources.includes(str(o.trafficSourceId))) &&
      (care === null || care === obj(o.careBy).id) &&
      (customer === null || customer === o.customerId) &&
      (carrier === null || r.shipment?.carrierKey === carrier) &&
      (tracking === "" || str(r.shipment?.trackingCode).toUpperCase() === tracking) &&
      (variant === null || objs(o.items).some((x) => x.variantId === variant)) &&
      (group === null || inGroup(r, group)) &&
      (type === null || typeOf(o) === type) &&
      (q.get("duplicateSuspect") !== "true" || suspect(r)) &&
      (warehouse === null || warehouse === o.warehouseId) &&
      (channels.length === 0 || channels.includes(str(o.channel))) &&
      inReport(r, q)
    );
  });
}

function counts(q: URLSearchParams, viewer: Viewer): Obj {
  const all = match(q, viewer);
  const n = (labels: readonly string[]) => all.filter((r) => labels.includes(r.label)).length;
  const labels = Object.values(GROUPS).flat();
  const cancelled = all.filter((r) => r.label === "cancelled").map((r) => cancelKind(r.order));
  return {
    total: all.length,
    groups: Object.entries(GROUPS).map(([group, l]) => ({ group, labels: l, count: n(l), attention: 0 })),
    labels: labels.map((label) => ({ label, count: n([label]) })),
    cancelKinds: ["customer", "out_of_stock", "system", "carrier"].map((kind) => ({
      kind,
      count: cancelled.filter((k) => k === kind).length,
    })),
    // Như máy chủ: chỉ có khi lọc theo ngày tạo.
    ...(q.has("createdFrom")
      ? {
          statusGroups: Object.keys(STATUS_GROUPS).map((group) => ({
            group,
            count: all.filter((r) => inGroup(r, group)).length,
          })),
        }
      : {}),
    packSteps: ["to_send", "to_pack", "to_pickup"].map((step) => ({
      step,
      count: all.filter((r) => inStep(r, step)).length,
    })),
  };
}

/** Đơn giao hàng rút gọn cho bảng Kênh bán và biểu đồ của Tổng quan. */
export function shipOrders(): { at: number; channel: string; revenue: number; items: number }[] {
  return ROWS.filter((r) => typeOf(r.order) === "ship").map((r) => ({
    at: Date.parse(str(r.order.createdAt)),
    channel: str(r.order.channel),
    revenue: num(r.order.grandTotal),
    items: sum(objs(r.order.items).map((x) => num(x.qty))),
  }));
}

function page(q: URLSearchParams, viewer: Viewer): Obj {
  const labels = q.getAll("label");
  const kinds = q.getAll("cancelKind");
  const hits = match(q, viewer).filter(
    (r) =>
      (labels.length === 0 || labels.includes(r.label)) &&
      // cancelKind chỉ thu hẹp phần đơn đã hủy; nhãn khác trong danh sách vẫn giữ như máy chủ.
      (kinds.length === 0 || (r.label === "cancelled" ? kinds.includes(cancelKind(r.order)) : labels.length > 0)),
  );
  const at = Number(q.get("cursor") ?? "0");
  const end = at + Number(q.get("limit") ?? "50");
  return { items: hits.slice(at, end).map(itemOf), ...(end < hits.length ? { nextCursor: String(end) } : {}) };
}

/** Đơn đã xóa, mới nhất trước (màn Lịch sử sửa xóa). */
const DELETED: Obj[] = [];
/** Đơn gốc của từng dòng đã xóa, để lọc theo phạm vi. */
const DELETED_FROM = new WeakMap<Obj, Obj>();
/** Kích thước của lần hỏi giá gần nhất, theo mã đơn. */
const QUOTED_SIZE = new Map<string, string>();
const sizeKey = (b: Obj) => JSON.stringify([b.lengthCm, b.widthCm, b.heightCm]);

// ---- Trả hàng
interface ReturnRow {
  ret: Obj;
  row: Row;
}
const RETURNS: ReturnRow[] = [];
const DEBTS: Obj[] = [];
/** Tài khoản nhận hoàn theo mã khách, như customer.customer_bank_accounts: số đầy đủ chỉ ra ở đường "reveal". */
const BANK_ACCOUNTS = new Map<string, Obj>(
  [0, 2, 5].map((i) => [
    pick(PEOPLE_ROWS, i * 3 + 1).id,
    {
      id: nextId(0x63),
      bankBin: pick(["970436", "970422", "970407"], i),
      bankName: pick(["Vietcombank", "MBBank", "Techcombank"], i),
      bankAccount: `19031234${String(5000 + i * 678)}`,
      accountHolder: pick(["NGUYEN THI LAN", "TRAN VAN BINH", "LE THI HOA"], i),
      savedAt: "2026-12-30T03:00:00Z",
    },
  ]),
);
/** Dạng che gửi kèm danh sách: ngân hàng, 4 số cuối, chủ tài khoản, ngày lưu. */
function maskedAccount(a: Obj) {
  const { bankAccount, ...rest } = a;
  return { ...rest, bankLast4: str(bankAccount).slice(-4) };
}
function withAccount(d: Obj): Obj {
  const customerId = ROWS.find((r) => r.order.id === d.orderId)?.order.customerId;
  if (typeof customerId !== "string") return d;
  const a = BANK_ACCOUNTS.get(customerId);
  if (a !== undefined || d.status !== "open") {
    return { ...d, customerId, ...(a === undefined ? {} : { bankAccount: maskedAccount(a) }) };
  }
  // Chưa có tài khoản, xoay ba ca theo khách: có cuộc chat chưa nhắn xin, đã nhắn xin, khách chưa có cuộc chat.
  // Cuộc chat là hội thoại hộp thư đầu tiên của Hộp chat giả (fakeHopChat), để bấm thử mở được.
  const nth = PEOPLE_ROWS.findIndex((p) => p.id === customerId) % 3;
  const chat = nth === 2 ? {} : { chat: { id: "0195f3b2-0084-7000-8000-000000000001" } };
  return { ...d, customerId, ...chat, ...(nth === 1 ? { accountAskedAt: d.createdAt } : {}) };
}
function saveAccount(customerId: string, body: Obj): Reply {
  const ok6 = /^\d{6}$/u.test(str(body.bankBin)) && /^\d{6,19}$/u.test(str(body.bankAccount));
  if (!ok6 || str(body.bankName) === "" || str(body.accountHolder).trim() === "") return err(422, "invalid_input");
  const a = {
    id: nextId(0x63),
    bankBin: body.bankBin,
    bankName: body.bankName,
    bankAccount: body.bankAccount,
    accountHolder: str(body.accountHolder).trim().toUpperCase(),
    savedAt: nowISO(),
  };
  BANK_ACCOUNTS.set(customerId, a);
  return ok(maskedAccount(a));
}
function addDebt(r: Row, source: string, amount: number, returnId?: unknown) {
  if (amount <= 0) return;
  DEBTS.unshift({
    id: nextId(0x62),
    orderId: r.order.id,
    orderCode: r.order.code,
    ...(returnId === undefined ? {} : { returnId }),
    source,
    amount,
    paidAmount: 0,
    status: "open",
    createdAt: nowISO(),
    version: 1,
  });
}

/** Dữ liệu dựng sẵn không ghi vào lịch trình; chỉ thao tác lúc bấm thử mới ghi. */
let booted = false;
const returnStep = (ret: Obj) => ({ code: str(ret.code), kind: str(ret.kind), status: str(ret.status) });

function addReturn(r: Row, body: Obj): ReturnRow {
  const items = objs(body.lines).flatMap((l) => {
    const it = objs(r.order.items).find((x) => x.id === l.orderItemId);
    if (it === undefined) return [];
    const qty = num(l.qty);
    return [
      {
        id: nextId(0x61),
        orderItemId: it.id,
        qty,
        refundAmount: Math.floor((num(it.netAmount) * qty) / num(it.qty, 1)),
        name: it.name,
        sku: it.sku,
        unitPrice: it.unitPrice,
        discount: Math.floor((num(it.lineDiscount) * qty) / num(it.qty, 1)),
        thumbnail: it.thumbnail,
      },
    ];
  });
  const fee = num(body.returnFee);
  const ret: Obj = {
    id: nextId(0x13),
    code: `TH${String(2_600 + RETURNS.length)}`,
    orderId: r.order.id,
    orderCode: r.order.code,
    customerName: obj(r.order.customer).fullName,
    customerPhone: obj(r.order.shipAddress).phone,
    kind: str(body.kind, "customer_return"),
    status: "requested",
    ...(body.reason === undefined ? {} : { reason: body.reason }),
    returnFee: fee,
    refundAmount:
      body.kind === "carrier_return"
        ? 0
        : typeof body.refundAmount === "number"
          ? body.refundAmount
          : Math.max(0, sum(items.map((x) => x.refundAmount)) - fee),
    items,
    createdBy: HOANG,
    createdAt: nowISO(),
    version: 1,
  };
  const row = { ret, row: r };
  RETURNS.unshift(row);
  if (ret.kind === "customer_return") returnOrder(r, ret);
  if (booted) log(r, { kind: "return", summary: { ...returnStep(ret), step: "created" } });
  r.order.returns = [...objs(r.order.returns), { id: ret.id, code: ret.code, kind: ret.kind, status: ret.status }];
  return row;
}
/** Đơn khách trả lại hàng sinh từ phiếu trả, như Nhanh: chỉ có món trả, tiền thu âm, đang chuyển cho tới khi kho nhận. */
function returnOrder(r: Row, ret: Obj): void {
  const o = r.order;
  const at = booted ? nowISO() : o.createdAt;
  const items: Obj[] = objs(ret.items).map((it, k) => ({
    ...objs(o.items).find((x) => x.id === it.orderItemId),
    id: nextId(0x21),
    position: k + 1,
    qty: it.qty,
    lineDiscount: it.discount,
    netAmount: it.refundAmount,
  }));
  const order: Obj = {
    id: nextId(0x15),
    code: `DT${String(2_600_100 + RETURNS.length)}`,
    version: 1,
    kind: "customer_return",
    sourceOrderId: o.id,
    sourceOrderCode: o.code,
    label: "shipping",
    status: statusOf("shipping"),
    customerId: o.customerId,
    customer: o.customer,
    createdAt: at,
    channel: "manual",
    warehouseId: o.warehouseId,
    trafficSourceId: o.trafficSourceId,
    careBy: o.careBy,
    createdBy: HOANG,
    packingStatus: "none",
    shippingFee: 0,
    orderDiscount: 0,
    couponDiscount: 0,
    prepaidTotal: 0,
    items,
    addressComplete: true,
    shipAddress: o.shipAddress,
    carrierNote: `Trả từ đơn: ${str(o.code)}`,
    returns: [],
    subtotal: sum(items.map((x) => num(x.unitPrice) * num(x.qty))),
    discountTotal: sum(items.map((x) => num(x.lineDiscount))),
    grandTotal: sum(items.map((x) => num(x.netAmount))),
    codAmount: 0,
    collectAmount: -num(ret.refundAmount),
  };
  const row: Row = {
    order,
    label: "shipping",
    shipment: undefined,
    timeline: [
      { at, kind: "status", refId: nextId(0x40), summary: { to: "shipping" }, actor: HOANG, actorType: "staff" },
    ],
  };
  // Dữ liệu dựng sẵn: đơn trả nằm ngay trên đơn gốc; lúc bấm thử: lên đầu danh sách.
  if (booted) ROWS.unshift(row);
  else ROWS.splice(ROWS.indexOf(r), 0, row);
  Object.assign(ret, { returnOrderId: order.id, returnOrderCode: order.code });
  o.returnOrders = [...objs(o.returnOrders), { id: order.id, code: order.code }];
}
function setReturn(x: ReturnRow, status: string): Obj {
  Object.assign(x.ret, { status, version: num(x.ret.version) + 1 });
  // Kho đã nhận hàng: đơn trả sang Thành công.
  const back = status === "restocked" ? ROWS.find((n) => n.order.id === x.ret.returnOrderId) : undefined;
  if (back !== undefined) relabel(back, "delivered");
  x.row.order.returns = objs(x.row.order.returns).map((s) => (s.id === x.ret.id ? { ...s, status } : s));
  return x.ret;
}
function receive(x: ReturnRow, lines: Obj[]): Obj {
  for (const it of objs(x.ret.items)) {
    const l = lines.find((n) => n.orderItemId === it.orderItemId);
    Object.assign(it, { sellable: l?.sellable, damaged: l?.damaged, missing: l?.missing });
    const v = VARIANTS.find((n) => n.sku === it.sku);
    if (v !== undefined) v.available += num(l?.sellable);
  }
  x.ret.receivedAt = nowISO();
  if (x.ret.kind === "carrier_return") {
    logStatus(x.row, x.row.label, "returned");
    if (x.row.shipment !== undefined) x.row.shipment.status = "returned";
    relabel(x.row, "returned");
    addDebt(x.row, "order_excess", num(x.row.order.prepaidTotal));
  } else {
    addDebt(x.row, "customer_return", num(x.ret.refundAmount), x.ret.id);
  }
  const out = setReturn(x, "restocked");
  log(x.row, { kind: "return", summary: { ...returnStep(x.ret), step: "received" } });
  return out;
}
const allLines = (r: Row) => objs(r.order.items).map((x) => ({ orderItemId: x.id, qty: x.qty }));
for (const r of ROWS) {
  const at = r.order.createdAt;
  if (r.label === "returning") addReturn(r, { kind: "carrier_return", lines: allLines(r) }).ret.createdAt = at;
  if (r.label === "returned") {
    const x = addReturn(r, { kind: "carrier_return", lines: allLines(r) });
    x.ret.createdAt = at;
    setReturn(x, "restocked");
  }
}
for (const [n, r] of ROWS.filter((x) => x.label === "delivered").entries()) {
  if (n % 4 !== 0) continue;
  const x = addReturn(r, {
    kind: "customer_return",
    lines: allLines(r).slice(0, 1),
    reason: n % 8 === 0 ? "Khách mặc không vừa, trả tại shop" : "Vải khác ảnh",
    returnFee: n % 8 === 0 ? 0 : 20_000,
  });
  x.ret.createdAt = r.order.createdAt;
  if (n % 8 === 0) setReturn(x, "restocked");
}

// Đơn đã giao rải đều 40 ngày, để báo cáo theo ngày có số ở mọi ngày; ngày nhiều ngày ít.
for (let k = 0; k < 160; k++) {
  const i = 5000 + k * 7 + (k % 3);
  const row = buildRow(i, START, new Date(START - (6 + k * 6 + (k % 5) * 3) * HOUR).toISOString());
  const older = ROWS.findIndex((r) => str(r.order.createdAt) < str(row.order.createdAt));
  ROWS.splice(older < 0 ? ROWS.length : older, 0, row);
}

// Khách lên nhiều đơn giống nhau trong một ngày (plan việc 12b): cùng khách với đơn thứ 4 đang có nhãn Nghi trùng.
const TWINS = new Set<unknown>([id(0x10, 3)]);
const NOT_TWINS = new Set<string>();
const pairOf = (a: unknown, b: unknown) => [str(a), str(b)].sort().join(" ");
for (const [n, t] of [
  { hours: 2.2, label: "new", take: [0, 1] },
  { hours: 5, label: "shipping", take: [0] },
  { hours: 20, label: "delivered", take: [1] },
].entries()) {
  const src = ROWS.find((r) => r.order.id === id(0x10, 3));
  if (src === undefined) break;
  const at = new Date(START - t.hours * HOUR).toISOString();
  const row = buildRow(
    9_400 + LABELS.indexOf(t.label) - (9_400 % LABELS.length),
    START,
    t.label === "delivered" ? at : undefined,
  );
  const o = src.order;
  Object.assign(row.order, {
    code: `DH${String(26_004_790 - n * 4)}`,
    createdAt: at,
    channel: o.channel,
    createdBy: o.createdBy,
    careBy: o.careBy,
    trafficSourceId: o.trafficSourceId,
    customerId: o.customerId,
    customer: o.customer,
    shipAddress: o.shipAddress,
    items: objs(o.items)
      .filter((_, k) => t.take.includes(k))
      .map((x, k) => ({ ...x, id: id(0x21, 99_000 + n * 10 + k) })),
  });
  money(row.order);
  TWINS.add(row.order.id);
  const older = ROWS.findIndex((r) => str(r.order.createdAt) < at);
  ROWS.splice(older < 0 ? ROWS.length : older, 0, row);
}
/** Các đơn còn nghi trùng với đơn r, mới nhất trước. */
const twinsOf = (r: Row): Row[] =>
  r.label === "cancelled" || !TWINS.has(r.order.id)
    ? []
    : ROWS.filter(
        (x) =>
          x !== r &&
          x.label !== "cancelled" &&
          TWINS.has(x.order.id) &&
          !NOT_TWINS.has(pairOf(x.order.id, r.order.id)) &&
          objs(x.order.items).some((a) => objs(r.order.items).some((b) => a.variantId === b.variantId)),
      );
const suspect = (r: Row) => twinsOf(r).length > 0;

for (const r of ROWS) {
  if (r.label === "cancelled") addDebt(r, "order_cancel", num(r.order.prepaidTotal));
  if (r.label === "returned") addDebt(r, "order_excess", num(r.order.prepaidTotal));
}

booted = true;
// Lượt dùng mã của các đơn dựng sẵn; đơn đã hủy thì lượt đã trả lại.
for (const { order: o } of [...ROWS].reverse()) {
  if (typeof o.couponCode !== "string") continue;
  takeCode(o.couponCode, o, num(o.couponDiscount), () => o.label === "delivered");
  if (o.label === "cancelled") releaseCode(o);
}

// ---- Thêm, sửa đơn
interface Reply {
  status: number;
  body: unknown;
}
const ok = (body: unknown, status = 200): Reply => ({ status, body });
const err = (status: number, error: string, extra: Obj = {}): Reply => ({
  status,
  body: { error, request_id: "gia-1", ...extra },
});

/** Đơn nhân viên lên được bán âm (chủ shop 23/12): chỉ chặn biến thể không có. */
const short = (lines: readonly Obj[]): Reply | null =>
  lines.some((l) => variantOf(str(l.variantId)) === undefined) ? err(404, "not_found") : null;
function hold(r: Row, sign: 1 | -1): void {
  for (const l of objs(r.order.items)) {
    const v = variantOf(str(l.variantId));
    if (v !== undefined) v.available -= sign * num(l.qty);
  }
}
const unit = (code: unknown) => ADMIN.find((u) => u.code === code);
function addressOf(a: Obj): Obj {
  const province = unit(a.provinceCode);
  const ward = unit(a.wardCode);
  return {
    ...a,
    ...(province === undefined ? {} : { provinceName: province.name }),
    ...(ward === undefined ? {} : { wardName: ward.name }),
    oldArea: oldAreaOf(a.oldWardCode) ?? a.oldArea,
  };
}
/** Giá chiến dịch của món cho đơn nhân viên; fakeChienDich gắn vào (tệp đó đọc tệp này nên không import ngược được). */
export const CAMPAIGN: { of: (variantId: string, price: number) => Obj | undefined } = { of: () => undefined };
const LOWERED = new Set<string>();
/** Như QuoteStaffCampaigns. Món vừa bị báo đổi giá (staleCampaigns) thì chiến dịch của nó còn giảm một nửa. */
export function campaignPrice(variantId: string): Obj | undefined {
  const v = variantOf(variantId);
  if (v === undefined) return undefined;
  const c = CAMPAIGN.of(variantId, v.price);
  const campaign =
    c !== undefined && LOWERED.has(variantId)
      ? { ...c, percent: Math.floor(num(c.percent) / 2), unitDiscount: Math.floor(num(c.unitDiscount) / 2) }
      : c;
  return { variantId, listPrice: v.price, ...(campaign === undefined ? {} : { campaign }) };
}
/** 409 campaign_changed như máy chủ. Thử lỗi: đặt đúng 7 cái món mới có chiến dịch thì lần lưu đầu báo giá vừa đổi. */
function staleCampaigns(lines: readonly Obj[], old: readonly Obj[]): Reply | null {
  const bad = lines.flatMap((l) => {
    if (l.campaign === undefined) return [];
    const want = obj(l.campaign);
    const kept = obj(old.find((x) => x.id === l.itemId)?.campaign);
    if (kept.id === want.id && kept.unitDiscount === want.unitDiscount) return [];
    if (num(l.qty) === 7) LOWERED.add(str(l.variantId));
    const now = campaignPrice(str(l.variantId));
    const c = obj(now?.campaign);
    return now === undefined || (c.id === want.id && c.unitDiscount === want.unitDiscount) ? [] : [now];
  });
  return bad.length === 0 ? null : err(409, "campaign_changed", { campaignPrices: bad });
}
function setLines(o: Obj, lines: readonly Obj[]): void {
  const old = objs(o.items);
  o.items = lines.flatMap((l, k) => {
    const v = variantOf(str(l.variantId));
    if (v === undefined) return [];
    const price = num(l.unitPrice, num(old.find((x) => x.id === l.itemId)?.unitPrice, v.price));
    const was = old.find((x) => x.id === l.itemId);
    const same =
      was !== undefined &&
      was.qty === l.qty &&
      num(was.lineDiscount) === num(l.lineDiscount) &&
      num(was.unitPrice) === price;
    const wasOn = obj(was?.campaign);
    const kept = l.campaign === undefined ? same : wasOn.id === obj(l.campaign).id;
    const campaign = kept ? was?.campaign : l.campaign === undefined ? undefined : obj(campaignPrice(v.id)).campaign;
    const off = campaign === undefined ? num(l.lineDiscount) : num(obj(campaign).unitDiscount) * num(l.qty, 1);
    return [
      {
        ...lineOf(v, num(l.qty, 1), off, str(l.itemId, nextId(0x21)), k, price),
        ...(campaign === undefined ? {} : { campaign }),
      },
    ];
  });
}
/** Như promotion (TD-5): số điểm tiêu phải qua luật, tính trên tiền hàng sau chiết khấu và mã. */
function pointsRefused(o: Obj, body: Obj): Reply | null {
  if (typeof body.pointsRedeemed !== "number") return null;
  const goods = sum(objs(o.items).map((x) => num(x.unitPrice) * num(x.qty) - num(x.lineDiscount)));
  const base = goods - num(body.orderDiscount, num(o.orderDiscount)) - num(o.couponDiscount);
  return kiemTieuDiem(o.customerId, body.pointsRedeemed, base, num(o.pointsRedeemed));
}
function applyFields(o: Obj, body: Obj): void {
  if (body.shippingDraft !== undefined) o.shippingDraft = body.shippingDraft;
  if (body.shipAddress !== undefined) {
    // Không gửi phone (số đang bị che): giữ số cũ.
    const a = addressOf({ phone: obj(o.shipAddress).phone, ...obj(body.shipAddress) });
    Object.assign(o, { shipAddress: a, addressComplete: a.provinceName !== undefined && a.wardName !== undefined });
  }
  for (const k of ["shippingFee", "orderDiscount", "carrierNote", "trafficSourceId"]) {
    if (body[k] !== undefined) o[k] = body[k];
  }
  const code = str(body.couponCode, str(o.couponCode));
  if (code === "") {
    releaseCode(o);
    Object.assign(o, { couponCode: undefined, couponDiscount: 0 });
  } else {
    // Đổi món, đổi giảm giá thì số giảm của mã tính lại, như promotion.Reprice.
    const goods = sum(objs(o.items).map((x) => num(x.unitPrice) * num(x.qty) - num(x.lineDiscount)));
    const { discount } = checkCode(code, goods - num(o.orderDiscount), code === o.couponCode);
    Object.assign(o, { couponCode: code, couponDiscount: discount });
    if (o.label !== "cancelled") takeCode(code, o, discount, () => o.label === "delivered");
  }
  if (typeof body.pointsRedeemed === "number") {
    datTieuDiem(str(o.customerId), { id: str(o.id), code: str(o.code) }, num(o.pointsRedeemed), body.pointsRedeemed);
    const pointsDiscount = body.pointsRedeemed * caiDatDiem().redeemValue;
    Object.assign(o, { pointsRedeemed: body.pointsRedeemed, pointsDiscount });
  }
  if (body.careBy === null) delete o.careBy;
  if (typeof body.careBy === "string") {
    const s = STAFF_ROWS.find((x) => x.id === body.careBy);
    if (s !== undefined) o.careBy = s;
  }
  money(o);
}

/** Như cash.SetPrepaid: tiền đặt cọc, chuyển khoản là số mong muốn; vượt tổng đơn thì từ chối cả lần lưu. */
function overPaid(body: Obj, o: Obj): boolean {
  const p = obj(body.prepaid);
  return body.prepaid !== undefined && num(p.deposit) + num(p.bankTransfer) > num(o.grandTotal);
}
function setPrepaid(r: Row, body: Obj): void {
  if (body.prepaid === undefined) return;
  const had = obj(r.order.prepaid);
  const next = obj(body.prepaid);
  for (const [k, method] of [
    ["deposit", "deposit"],
    ["bankTransfer", "bank_transfer"],
  ] as const) {
    const [from, to] = [num(had[k]), num(next[k])];
    if (from === to) continue;
    const summary = { method, amount: String(to - from), from: String(from), to: String(to) };
    log(r, { kind: "payment", summary });
  }
  Object.assign(r.order, { prepaid: next, prepaidTotal: num(next.deposit) + num(next.bankTransfer) });
  money(r.order);
}

/** Như ActiveSource của máy chủ: không chọn được nguồn đã ẩn. */
const retiredSource = (sourceId: unknown) => SOURCE_ROWS.some((s) => s.id === sourceId && !s.active);

let made = 0;
/** PQ-6: thân thiếu SĐT thì lấy của đơn ở phoneFromOrderId, của đơn gốc (đúng khách đó), không thì của khách. */
function keptPhone(body: Obj): string {
  if (body.phoneFromOrderId !== undefined)
    return str(obj(ROWS.find((x) => x.order.id === body.phoneFromOrderId)?.order.shipAddress).phone);
  const source = ROWS.find((x) => x.order.id === body.copiedFromOrderId)?.order;
  if (source !== undefined && source.customerId === body.customerId) return str(obj(source.shipAddress).phone);
  const p = PEOPLE_ROWS.find((x) => x.id === body.customerId);
  return str(obj(p?.address).phone, p?.phone ?? "");
}

function create(input: Obj, viewer: Viewer): Reply {
  if (retiredSource(input.trafficSourceId)) return err(422, "traffic_source_inactive");
  // Lấy SĐT hay copy từ một đơn ngoài phạm vi là đọc đơn đó.
  const sources = [input.phoneFromOrderId, input.copiedFromOrderId];
  const hidden = ROWS.find((x) => sources.includes(x.order.id) && access(factsOf(x.order), viewer.view) === "none");
  if (hidden !== undefined) return err(403, "forbidden");
  const actor = STAFF_ROWS.find((x) => x.id === viewer.userId) ?? HOANG;
  const typed = str(obj(input.shipAddress).phone);
  if (typed.includes("*")) return { status: 422, body: { error: "phone_masked", request_id: "gia-1" } };
  const from = ROWS.find((x) => x.order.id === input.phoneFromOrderId)?.order;
  if (input.phoneFromOrderId !== undefined && from?.customerId !== input.customerId)
    return { status: 422, body: { error: "source_order_not_found", request_id: "gia-1" } };
  const phone = typed !== "" ? typed : keptPhone(input);
  // Khách lạ không có gì để lấy: vẫn bắt buộc có SĐT.
  if (input.shipAddress !== undefined && phone === "")
    return { status: 422, body: { error: "invalid_input", request_id: "gia-1" } };
  const body: Obj =
    input.shipAddress === undefined ? input : { ...input, shipAddress: { ...obj(input.shipAddress), phone } };
  const lines = objs(body.items);
  const bad = short(lines) ?? staleCampaigns(lines, []);
  if (bad !== null) return bad;
  let p = PEOPLE_ROWS.find((x) => x.id === body.customerId);
  if (p === undefined) {
    const c = obj(body.customer);
    p = {
      id: nextId(0x11),
      code: `KH${String(1000 + PEOPLE_ROWS.length)}`,
      name: str(c.fullName),
      phone: str(c.phone),
      address: addressOf(obj(body.shipAddress)),
      delivered: 0,
      returned: 0,
    };
    PEOPLE_ROWS.push(p);
  }
  // Đếm riêng: ROWS co lại khi xóa đơn và dài ra khi có đơn trả, không dùng làm số thứ tự được.
  const n = TOTAL + made++;
  const label = str(body.intent, "new");
  const order: Obj = {
    id: id(0x10, n),
    code: `DH${String(26_004_812 + (n - TOTAL + 1) * 3)}`,
    version: 1,
    customerId: p.id,
    createdAt: nowISO(),
    channel: "manual",
    warehouseId: id(0x71, 0),
    careBy: actor,
    createdBy: actor,
    packingStatus: "none",
    orderDiscount: 0,
    couponDiscount: 0,
    prepaidTotal: 0,
    addressComplete: false,
    customer: { id: p.id, rootId: p.id, code: p.code, fullName: p.name, stats: statsOf(p) },
    returns: [],
  };
  setLines(order, lines);
  const noPoints = pointsRefused(order, body);
  if (noPoints !== null) return noPoints;
  applyFields(order, body);
  if (overPaid(body, order)) return err(422, "payment_exceeds_total");
  const r: Row = { order, label, shipment: undefined, timeline: [] };
  ROWS.unshift(r);
  hold(r, 1);
  log(r, { kind: "status", summary: { to: "new" } });
  setPrepaid(r, body);
  if (label !== "new") logStatus(r, "new", label);
  relabel(r, label);
  return ok(orderOut(r), 201);
}

// ---- Địa giới, đủ để thử ô chọn; tỉnh đầu có nhiều xã để thử tìm.
const ADMIN: { code: string; name: string; level: string; parentCode?: string }[] = PROVINCES.flatMap((name, i) => [
  { code: `T${String(i)}`, name, level: "province" },
  ...(WARDS[i] ?? []).map((w, k) => ({
    code: `T${String(i)}X${String(k)}`,
    name: w,
    level: "ward",
    parentCode: `T${String(i)}`,
  })),
]);

// ---- Hãng đổi trạng thái (công tắc giả lập của bản dữ liệu giả)
const CARRIER_MOVES: Record<string, string> = {
  shipping: "shipping",
  delivered: "delivered",
  delivery_failed: "delivery_failed",
  returning: "returning",
};
/** Vận đơn hãng từ chối của từng đơn: đơn không còn trỏ tới, chỉ còn trong danh sách vận đơn của đơn. */
const REFUSED = new Map<string, Obj>();
function carrierMove(body: Obj): Reply {
  const r = ROWS.find((x) => x.order.id === body.orderId);
  const to = str(body.to);
  const s = r?.shipment;
  if (r === undefined || s === undefined) return err(404, "not_found");
  s.lastCarrierEventAt = nowISO();
  if (to === "cancel_accepted") {
    logStatus(r, r.label, "cancelled", {}, CARRIER);
    s.status = "cancelled";
    hold(r, -1);
    return ok(relabel(r, "cancelled", { cancelReason: r.order.cancelReason ?? "other", cancelledViaCarrier: false }));
  }
  if (to === "cancel_rejected") {
    const back = r.before ?? "shipping";
    logStatus(r, r.label, back, { reason: "carrier_rejected_cancel" }, CARRIER);
    s.status = back;
    return ok(relabel(r, back));
  }
  if (to === "create_rejected") {
    REFUSED.set(str(r.order.id), {
      ...s,
      status: "cancelled",
      createState: "rejected",
      cancelKind: "create_rejected",
      createError: "spx_13451: Get Product Info Failed",
      trackingCode: undefined,
      lastStatusAt: nowISO(),
    });
    r.shipment = undefined;
    return ok(relabel(r, "confirmed", { currentShipmentId: undefined }));
  }
  if (to === "back_at_shop") {
    s.status = "returned";
    log(r, { kind: "shipment", summary: { shipmentCode: str(s.code), status: "returned" }, ...CARRIER });
    return ok(orderOut(r));
  }
  const label = CARRIER_MOVES[to];
  if (label === undefined) return err(400, "invalid_input");
  log(r, { kind: "shipment", summary: { shipmentCode: str(s.code), status: label }, ...CARRIER });
  s.status = label;
  if (label === "returning") addReturn(r, { kind: "carrier_return", lines: allLines(r) });
  return ok(relabel(r, label));
}

function quotes(r: Row, i: number): Obj {
  const base = 22_500 + (i % 3) * 4_000;
  const q = (n: number, service: string, serviceName: string, feeTotal: number, expectedDays: number) => ({
    quoteId: id(0x33, i * 10 + n),
    carrierAccountId: id(0x32, 0),
    carrierKey: "spx",
    accountName: "SPX Express",
    service,
    serviceName,
    status: "ok",
    feeTotal,
    expectedDays,
    validUntil: new Date(Date.now() + HOUR).toISOString(),
  });
  // Đơn thiếu địa chỉ: hãng không báo được phí.
  if (r.order.addressComplete !== true) {
    return {
      items: [
        {
          carrierAccountId: id(0x32, 0),
          carrierKey: "spx",
          accountName: "SPX Express",
          status: "error",
          errorCode: "address_unmapped",
        },
      ],
    };
  }
  return { items: [q(1, "1", "SPX Tiêu chuẩn", base, 3), q(2, "2", "SPX Hỏa tốc", base + 38_000, 1)] };
}

/** Trả lời giả cho các đường của Đơn hàng; undefined: đường khác, để bộ sinh theo schema lo. */
/** PQ-1: tạo đơn có giá khác niêm yết hay có giảm tay mà thiếu quyền thì 403, như máy chủ. */
export function chanTaoDon(body: Obj, perms: readonly string[]): Reply | undefined {
  const lines = objs(body.items);
  const priced = lines.some((l) => l.unitPrice !== undefined && l.unitPrice !== variantOf(str(l.variantId))?.price);
  const discounted = num(body.orderDiscount) !== 0 || lines.some((l) => num(l.lineDiscount) !== 0);
  const denied = (priced && !perms.includes("order.price")) || (discounted && !perms.includes("order.discount"));
  return denied ? err(403, "forbidden") : undefined;
}

export function donGia(
  method: string,
  url: URL,
  body: Obj,
  viewer = EVERYTHING,
  /** Quyền của tài khoản giả, cho các đường tài khoản nhận hoàn (mỗi đường một quyền như máy chủ). */
  can: (permission: string) => boolean = () => true,
): Reply | undefined {
  const path = url.pathname.replace("/api/v1", "");
  const q = url.searchParams;
  const call = `${method} ${path}`;
  switch (call) {
    case "GET /orders":
      return ok(page(q, viewer));
    case "POST /orders":
      return create(body, viewer);
    // Báo phí của đơn chưa lưu: như đơn đã lưu, không có mã báo phí.
    case "POST /shipping-quotes":
      return ok({
        items: objs(quotes({ order: { addressComplete: true } } as unknown as Row, num(body.itemCount)).items).map(
          (x) => ({ ...x, quoteId: undefined }),
        ),
      });
    case "GET /orders/counts":
      return ok(counts(q, viewer));
    // Công tắc giả lập hãng vận chuyển: không phải lệnh của nhân viên, không theo phạm vi.
    case "POST /gia/hang":
      return carrierMove(body);
    case "GET /catalog/categories":
      return ok(CATEGORIES);
    case "GET /traffic-sources":
      return ok({ items: SOURCE_ROWS });
    case "GET /identity/users":
      return ok(
        STAFF_ROWS.map((s, i) => ({
          id: s.id,
          email: `nv${String(i)}@qa.invalid`,
          displayName: s.name,
          status: "active",
          grants: [],
        })),
      );
    case "GET /inventory/warehouses":
      // Kho của mọi đơn giả, thêm một kho trống để thử ô lọc kho.
      return ok([
        { ...WAREHOUSE, status: "active" },
        { id: "0195f3b2-0071-7000-8000-000000000001", code: "PHU", name: "Kho phụ", status: "active" },
      ]);
    case "GET /old-admin-units":
      return ok({ items: oldUnits(q.get("parent") ?? "") });
    case "GET /admin-units": {
      const text = fold(q.get("q") ?? "");
      const parent = q.get("parent");
      const units = ADMIN.filter((u) => (parent === null ? u.level === "province" : u.parentCode === parent));
      // Máy chủ: tỉnh trả đủ, không lọc; xã lọc theo q, tối đa 50.
      return ok({ items: parent === null ? units : units.filter((u) => fold(u.name).includes(text)).slice(0, 50) });
    }
    case "GET /customers": {
      const text = fold(q.get("q") ?? "").replace(/\s/gu, "");
      return ok({
        items: PEOPLE_ROWS.filter((p) => fold(`${p.name} ${p.phone}`).replace(/\s/gu, "").includes(text)).map((p) => ({
          id: p.id,
          code: p.code,
          fullName: p.name,
          phones: [p.phone],
          stats: statsOf(p),
        })),
      });
    }
    case "GET /catalog/variants/search": {
      const words = fold(q.get("q") ?? "").split(/\s+/u);
      return ok(
        [...VARIANTS, ...catalogVariants()]
          .filter((v) => words.every((w) => fold(`${v.sku} ${fullName(v)}`).includes(w)))
          .slice(0, Number(q.get("limit") ?? "20"))
          .map((v) => ({
            variantId: v.id,
            productId: productIdOf(v.id),
            sku: v.sku,
            barcode: "",
            productCode: v.sku.split("-")[0],
            productName: v.name,
            color: v.color,
            size: v.size,
            price: v.price,
            sellable: v.sellable !== false,
            saleStatus: v.saleStatus ?? "active",
            thumbnail: v.thumbnail,
            ...(q.has("warehouseId") ? { available: v.available } : {}),
          })),
      );
    }
    case "GET /coupon-check":
      return ok(checkCode(q.get("code") ?? "", Number(q.get("base") ?? "0")));
    case "GET /order-duplicates": {
      const r = ROWS.find((x) => x.order.id === q.get("orderId"));
      if (r === undefined) return err(404, "not_found");
      const no = denied(r, viewer, method);
      if (no !== null) return no;
      const all = twinsOf(r);
      const seen = all.filter((x) => listed(x.order, viewer));
      return ok({
        items: seen.map((x) => ({
          order: itemOf(r),
          otherOrder: itemOf(x),
          matchedBy: "customer",
          createdAt: r.order.createdAt,
        })),
        ...(all.length > seen.length ? { hiddenCount: all.length - seen.length } : {}),
      });
    }
    case "GET /order-duplicate-check": {
      const variants = q.getAll("variantIds");
      return ok({
        items: ROWS.filter(
          (r) =>
            r.order.customerId === q.get("customerId") &&
            listed(r.order, viewer) &&
            Date.now() - Date.parse(str(r.order.createdAt)) < 24 * HOUR &&
            objs(r.order.items).some((x) => variants.includes(str(x.variantId))),
        ).map(itemOf),
      });
    }
    case "POST /orders/print-log":
      for (const r of ROWS)
        if (Array.isArray(body.orderIds) && body.orderIds.includes(r.order.id)) log(r, { kind: "print" });
      return { status: 204, body: null };
    case "POST /orders/packing": {
      const to = body.to === "packed" ? "packed" : "packing";
      const ids: unknown[] = Array.isArray(body.orderIds) ? body.orderIds : [];
      const out = ROWS.find((x) => ids.includes(x.order.id) && denied(x, viewer, method) !== null);
      if (out !== undefined) return err(403, "forbidden");
      return ok({
        items: ids.map((orderId) => {
          const r = ROWS.find((x) => x.order.id === orderId);
          if (r === undefined || !["confirmed", "packing"].includes(r.label)) return { orderId, result: "not_allowed" };
          if (r.label === to) return { orderId, result: "already_further" };
          log(r, {
            kind: "note",
            actorType: "service",
            note: to === "packed" ? "Đã đóng gói" : "Chuyển sang Đang đóng gói",
          });
          relabel(r, to, { packingStatus: to === "packed" ? "packed" : "picking" });
          return { orderId, result: "updated" };
        }),
      });
    }
    case "GET /returns": {
      const kind = q.get("kind");
      const status = q.get("status");
      const orderId = q.get("orderId");
      const text = fold(q.get("q") ?? "").replace(/\s/gu, "");
      const from = Date.parse(q.get("createdFrom") ?? "1970-01-01");
      const to = Date.parse(q.get("createdTo") ?? "2999-01-01");
      const hits = RETURNS.filter((x) => listed(x.row.order, viewer))
        .map((x) => x.ret)
        .filter(
          (r) =>
            (kind === null || r.kind === kind) &&
            (status === null || r.status === status) &&
            (orderId === null || r.orderId === orderId) &&
            Date.parse(str(r.createdAt)) >= from &&
            Date.parse(str(r.createdAt)) < to &&
            fold(
              `${str(r.code)} ${str(r.orderCode)} ${str(r.returnOrderCode)} ${str(r.customerName)} ${str(r.customerPhone)}`,
            )
              .replace(/\s/gu, "")
              .includes(text),
        );
      hits.sort((x, y) => str(y.createdAt).localeCompare(str(x.createdAt)));
      const at = Number(q.get("cursor") ?? "0");
      const end = at + Number(q.get("limit") ?? "50");
      return ok({ items: hits.slice(at, end), ...(end < hits.length ? { nextCursor: String(end) } : {}) });
    }
    case "GET /deleted-orders": {
      const at = Number(q.get("cursor") ?? "0");
      const end = at + Number(q.get("limit") ?? "50");
      const gone = DELETED.filter((d) => listed(DELETED_FROM.get(d) ?? {}, viewer));
      return ok({ items: gone.slice(at, end), ...(end < gone.length ? { nextCursor: String(end) } : {}) });
    }
    case "GET /refund-obligations/counts": {
      const of = (s: string) => DEBTS.filter((d) => d.status === s);
      return ok({
        total: DEBTS.length,
        open: of("open").length,
        paid: of("paid").length,
        waived: of("waived").length,
        openRemaining: of("open").reduce((n, d) => n + num(d.amount) - num(d.paidAmount), 0),
      });
    }
    case "GET /refund-obligations":
      return ok({
        items: DEBTS.filter(
          (d) =>
            (q.get("orderId") === null || d.orderId === q.get("orderId")) &&
            (q.get("status") === null || d.status === q.get("status")) &&
            denied(
              ROWS.find((r) => r.order.id === d.orderId),
              viewer,
              method,
            ) === null,
        ).map(withAccount),
      });
    default:
      break;
  }

  if (/^\/inventory\/warehouses\/[^/]+\/pickup$/u.test(path) && method === "GET") {
    return ok({
      warehouseId: WAREHOUSE.id,
      name: "ELIMAZ",
      phone: "0900000000",
      line: "Số 1 đường Thử, phường Mẫu, Hà Nội",
      version: 1,
    });
  }
  const customer = /^\/customers\/([^/]+)$/u.exec(path);
  if (customer !== null && method === "GET") {
    const p = PEOPLE_ROWS.find((x) => x.id === customer[1]);
    if (p === undefined) return err(404, "not_found");
    const link = { customerId: p.id };
    return ok({
      id: p.id,
      rootId: p.id,
      code: p.code,
      fullName: p.name,
      lifecycle: "customer",
      stats: statsOf(p),
      memberIds: [p.id],
      identities: [{ ...link, id: p.id, kind: "phone", value: p.phone, source: "order", createdAt: nowISO() }],
      addresses: [{ ...link, id: p.id, address: p.address, isDefault: true, version: 1 }],
      tags: [],
      version: 1,
      createdAt: nowISO(),
    });
  }

  // Tài khoản nhận hoàn theo khách: xem dạng che (customer.detail), lưu (customer.write).
  const byCustomer = /^\/customers\/([^/]+)\/bank-account$/u.exec(path);
  if (byCustomer !== null && method === "GET") {
    if (!can("customer.detail")) return err(403, "forbidden");
    const a = BANK_ACCOUNTS.get(str(byCustomer[1]));
    return ok({ storable: true, ...(a === undefined ? {} : { bankAccount: maskedAccount(a) }) });
  }
  if (byCustomer !== null && method === "PUT") {
    return can("customer.write") ? saveAccount(str(byCustomer[1]), body) : err(403, "forbidden");
  }
  // Người ghi hoàn tiền lưu và xem số qua khoản hoàn đang mở: máy chủ tự lấy khách của đơn.
  const bank = /^\/refund-obligations\/([^/]+)\/bank-account(\/reveal)?$/u.exec(path);
  if (bank !== null) {
    if (!can("cash.refunds.record")) return err(403, "forbidden");
    const d = DEBTS.find((x) => x.id === bank[1]);
    const r = ROWS.find((x) => x.order.id === d?.orderId);
    if (d === undefined || r === undefined) return err(404, "not_found");
    const no = denied(r, viewer, method);
    if (no !== null) return no;
    if (d.status !== "open") return err(409, "invalid_transition");
    const customerId = str(r.order.customerId);
    if (bank[2] === undefined) return method === "PUT" ? saveAccount(customerId, body) : undefined;
    const a = BANK_ACCOUNTS.get(customerId);
    if (method !== "POST") return undefined;
    return a === undefined ? err(404, "not_found") : ok({ ...maskedAccount(a), bankAccount: a.bankAccount });
  }

  const debt = /^\/refund-obligations\/([^/]+)\/(payments|waive)$/u.exec(path);
  if (debt !== null) {
    const d = DEBTS.find((x) => x.id === debt[1]);
    if (d === undefined) return err(404, "not_found");
    const no = denied(
      ROWS.find((r) => r.order.id === d.orderId),
      viewer,
      method,
    );
    if (no !== null) return no;
    if (debt[2] === "waive") {
      return ok(Object.assign(d, { status: "waived", waiveReason: body.reason, version: num(d.version) + 1 }));
    }
    // Chuyển khoản: mã tài khoản gửi lên phải là tài khoản đang lưu của khách (không gửi = chưa có), như máy chủ.
    if (body.method === "transfer" && obj(withAccount(d).bankAccount).id !== body.bankAccountId) {
      return err(409, "version_conflict");
    }
    const paidAmount = num(d.paidAmount) + num(body.amount);
    if (paidAmount > num(d.amount)) return err(422, "invalid_input");
    const status = paidAmount === d.amount ? "paid" : "open";
    return ok(Object.assign(d, { paidAmount, status, version: num(d.version) + 1 }));
  }

  const ret = /^\/returns\/([^/]+)(?:\/(.+))?$/u.exec(path);
  if (ret !== null) {
    const x = RETURNS.find((n) => n.ret.id === ret[1]);
    if (x === undefined) return err(404, "not_found");
    const no = denied(x.row, viewer, method);
    if (no !== null) return no;
    if (ret[2] === "receive") return ok(receive(x, objs(body.lines)));
    if (ret[2] === "cancel") return ok(setReturn(x, "cancelled"));
    return ok(x.ret);
  }

  const ship = /^\/shipments\/([^/]+)(?:\/(.+))?$/u.exec(path);
  if (ship !== null) {
    const r = ROWS.find((x) => x.shipment?.id === ship[1]);
    const s = r?.shipment;
    if (r === undefined || s === undefined) return undefined;
    const no = denied(r, viewer, method);
    if (no !== null) return no;
    switch (ship[2] ?? "") {
      case "":
        return ok(s);
      case "sync":
        // Vận đơn chưa rõ: hỏi lại hãng thì ra mã.
        if (s.createState === "unknown") {
          Object.assign(s, { createState: "created", status: "awaiting_pickup", trackingCode: "SPXVN06999000111" });
          log(r, { kind: "note", note: "SPX đã nhận vận đơn", ...CARRIER });
          relabel(r, "awaiting_pickup");
        }
        return ok(s, 202);
      case "events": {
        // Chỉ chặng của vận đơn này: đơn gửi lại lần hai không lẫn chặng của vận đơn cũ.
        const all = r.timeline
          .filter(
            (t) => t.kind === "shipment" && obj(t.summary).shipmentCode === s.code && obj(t.summary).step !== "created",
          )
          .map((t) => ({
            id: t.refId,
            occurredAt: t.at,
            recordedAt: t.at,
            source: t.actorType === "carrier" ? "carrier_webhook" : "staff",
            rawStatus: obj(t.summary).status,
            status: obj(t.summary).status,
            applied: true,
          }));
        // Hàng đã lấy thì qua hai kho của SPX, vẫn "đang chuyển" như máy chủ thật ghi.
        const picked = all.findLast((x) => x.status === "shipping" && x.source === "carrier_webhook");
        if (picked !== undefined) {
          const hop = (n: number, station: string, heading: boolean) => ({
            ...picked,
            id: `${str(picked.id).slice(0, -1)}${String.fromCodePoint(96 + n)}`,
            occurredAt: new Date(Date.parse(str(picked.occurredAt)) + n * 60_000).toISOString(),
            applied: false,
            ignoredReason: "duplicate_state",
            station,
            heading,
          });
          all.push(hop(1, "20-HNI Hoang Mai 2 Hub", false), hop(2, "DN Mega SOC", true), hop(3, "DN Mega SOC", false));
        }
        const at = Number(q.get("cursor") ?? "0");
        const end = at + Number(q.get("limit") ?? "50");
        return ok({ items: all.slice(at, end), ...(end < all.length ? { nextCursor: String(end) } : {}) });
      }
      case "return-request":
        return ok(Object.assign(s, { returnMessage: "to_message", returnReason: body.reason }));
      case "return-request/messaged":
        log(r, { kind: "note", note: "Đã nhắn SPX hoàn hàng" });
        return ok(
          Object.assign(s, { returnMessage: "messaged", returnMessagedAt: nowISO(), returnMessagedByName: "Quyên" }),
        );
      default:
        return undefined;
    }
  }

  const pair = /^\/order-duplicates\/([^/]+)\/([^/]+)\/resolve$/u.exec(path);
  if (pair !== null) {
    const [x, y] = [pair[1], pair[2]].map((v) => ROWS.find((r) => r.order.id === v));
    if (x === undefined || y === undefined) return err(404, "not_found");
    if (!can("order.duplicates.resolve")) return err(403, "forbidden");
    const no = denied(x, viewer, method) ?? denied(y, viewer, method);
    if (no !== null) return no;
    if (body.action !== "not_duplicate") return err(400, "invalid_input");
    NOT_TWINS.add(pairOf(x.order.id, y.order.id));
    return ok({
      order: itemOf(x),
      otherOrder: itemOf(y),
      matchedBy: "customer",
      createdAt: x.order.createdAt,
      resolution: "not_duplicate",
      resolvedAt: nowISO(),
    });
  }

  const m = /^\/orders\/([^/]+)(?:\/(.+))?$/u.exec(path);
  if (m === null) return undefined;
  const i = ROWS.findIndex((x) => x.order.id === m[1]);
  const r = ROWS[i] ?? CTV_ORDERS.find((x) => x.order.id === m[1]);
  if (r === undefined) return err(404, "not_found");
  const no = denied(r, viewer, method);
  if (no !== null) return no;
  if (i < 0 && method !== "GET" && m[2] !== "returns") return err(422, "order_not_editable");
  const o = r.order;
  const n = Number.parseInt(str(o.id).slice(-12), 16);
  // Như máy chủ: đơn đang chờ khách chuyển khoản không xác nhận, không đổi trạng thái chờ, không gửi hãng.
  if (r.label === AWAITING && method === "POST" && ["confirm", "pending", "shipments"].includes(m[2] ?? ""))
    return err(409, AWAITING);
  switch (`${method} ${m[2] ?? ""}`) {
    case "GET ":
      return ok({
        ...orderOut(r),
        paymentAttempt: attemptOf(str(o.id)),
        ...(listed(o, viewer) ? {} : { readOnly: true }),
        duplicateSuspect: suspect(r),
      });
    case "GET timeline":
      return ok({ items: r.timeline });
    case "GET payments":
      return ok({ items: paymentsOf(r) });
    case "PATCH ": {
      const lines = body.lines === undefined ? undefined : objs(body.lines);
      const bad = lines === undefined ? null : (short(lines) ?? staleCampaigns(lines, objs(o.items)));
      if (bad !== null) return bad;
      // Giữ nguyên nguồn cũ (dù đã ẩn) thì được; đổi sang nguồn đã ẩn thì không.
      if (body.trafficSourceId !== o.trafficSourceId && retiredSource(body.trafficSourceId))
        return err(422, "traffic_source_inactive");
      const live = r.label !== "cancelled";
      const trial = structuredClone(o);
      if (lines !== undefined) setLines(trial, lines);
      for (const k of ["shippingFee", "orderDiscount"]) if (body[k] !== undefined) trial[k] = body[k];
      money(trial);
      if (overPaid(body, trial)) return err(422, "payment_exceeds_total");
      const noPoints = pointsRefused(trial, body);
      if (noPoints !== null) return noPoints;
      if (lines !== undefined) {
        if (live) hold(r, -1);
        setLines(o, lines);
        if (live) hold(r, 1);
      }
      applyFields(o, body);
      setPrepaid(r, body);
      const fields = Object.keys(body).filter((k) => k !== "version" && k !== "prepaid");
      if (fields.length > 0) log(r, { kind: "edit", summary: Object.fromEntries(fields.map((k) => [k, "x"])) });
      o.version = num(o.version) + 1;
      return ok(orderOut(r));
    }
    case "POST confirm":
    case "POST approve-discount":
      if (o.addressComplete !== true) return err(422, "address_incomplete");
      logStatus(r, r.label, "confirmed");
      return ok(relabel(r, "confirmed"));
    case "POST pending": {
      const to =
        body.reason === "out_of_stock" ? "out_of_stock" : body.reason === undefined ? "new" : "awaiting_customer";
      log(r, { kind: "status", summary: { from: "new", to: "new", ...(to === "new" ? {} : { toPending: to }) } });
      return ok(relabel(r, to));
    }
    case "POST claim":
      if (!r.timeline.some((t) => t.kind === "claim")) log(r, { kind: "claim" });
      return { status: 204, body: null };
    case "POST reopen": {
      const bad = short(objs(o.items));
      if (bad !== null) return bad;
      // Mã của đơn số chẵn coi như hết lượt, để thử hộp "bỏ mã rồi mở lại".
      if (o.couponCode !== undefined && body.dropCoupon !== true && n % 2 === 0) {
        return err(422, "coupon_rejected", { reason: "exhausted" });
      }
      if (body.dropCoupon === true) applyFields(o, { couponCode: "" });
      logStatus(r, "cancelled", "confirmed", { reason: "reopened" });
      const out = relabel(r, "confirmed", {
        cancelReason: undefined,
        cancelKind: undefined,
        cancelledViaCarrier: undefined,
        currentShipmentId: undefined,
      });
      hold(r, 1);
      if (typeof o.couponCode === "string") {
        takeCode(o.couponCode, o, num(o.couponDiscount), () => o.label === "delivered");
      }
      return ok(out);
    }
    case "POST cancel": {
      const reason = str(body.reason);
      if (r.shipment !== undefined) {
        r.before = r.label;
        r.shipment.status = "cancel_requested";
        logStatus(r, r.label, "cancel_requested", { reason });
        return ok(relabel(r, "cancel_requested", { cancelReason: reason }));
      }
      logStatus(r, r.label, "cancelled", { reason });
      hold(r, -1);
      return ok(
        relabel(r, "cancelled", {
          cancelReason: reason,
          cancelKind: body.kind === "out_of_stock" ? body.kind : "customer",
        }),
      );
    }
    case "POST delete": {
      const free = [
        "new",
        AWAITING,
        "draft",
        "awaiting_customer",
        "awaiting_discount_approval",
        "out_of_stock",
        "confirmed",
      ];
      const packed = ["packing", "packed"].includes(r.label) && r.shipment === undefined;
      const dead = r.label === "cancelled" && (r.shipment?.trackingCode ?? "") === "";
      if (!free.includes(r.label) && !packed && !dead) return err(422, "order_not_deletable");
      if (r.label !== "cancelled") hold(r, -1);
      releaseCode(o);
      ROWS.splice(i, 1);
      const gone: Obj = {
        id: o.id,
        orderCode: o.code,
        deletedAt: nowISO(),
        deletedBy: HOANG,
        customerName: obj(o.customer).fullName,
        shipAddress: o.shipAddress,
        label: r.label,
        ...(r.label === "cancelled" ? { cancelKind: cancelKind(o) } : {}),
      };
      DELETED.unshift(gone);
      DELETED_FROM.set(gone, o);
      return { status: 204, body: null };
    }
    case "POST notes":
      log(r, { kind: "note", note: body.body });
      return ok({ id: nextId(0x51), body: body.body, createdAt: nowISO() }, 201);
    case "GET shipping-quotes":
      return ok(quotes(r, n));
    case "POST shipping-quotes":
      QUOTED_SIZE.set(str(o.id), sizeKey(body));
      return ok({ requestId: nextId(0x34) }, 202);
    case "GET shipments":
      return ok({ items: [r.shipment, REFUSED.get(str(o.id))].filter((x) => x !== undefined) });
    case "POST shipments": {
      const chosen = objs(quotes(r, n).items).find((x) => x.quoteId === body.quoteId);
      // Như máy chủ: kích thước gửi khác lúc hỏi giá thì giá đó không dùng được.
      if (chosen !== undefined && QUOTED_SIZE.get(str(o.id)) !== sizeKey(body)) return err(409, "quote_stale");
      // Đơn có mã chia hết cho 10: hãng từ chối; chia 10 dư 5: chưa rõ hãng đã nhận. Để thử hai đường lỗi.
      if (n < TOTAL && n % 10 === 0) return err(422, "address_unmapped");
      const s = newShipment(o, n, "awaiting_pickup", nowISO());
      Object.assign(s, {
        ...(chosen === undefined ? {} : { fee: chosen.feeTotal, service: chosen.serviceName }),
        ...(body.weightGrams === undefined ? {} : { weightGrams: body.weightGrams }),
        ...(body.options === undefined ? {} : { options: body.options }),
      });
      const unsure = n < TOTAL && n % 10 === 5;
      if (unsure) Object.assign(s, { status: "creating", createState: "unknown", trackingCode: undefined });
      r.shipment = s;
      relabel(r, unsure ? "sending" : "awaiting_pickup", { currentShipmentId: s.id });
      log(r, { kind: "shipment", summary: { shipmentCode: str(s.code), status: str(s.status) } });
      return ok(s, 201);
    }
    case "POST returns":
      return ok(addReturn(r, body).ret, 201);
    default:
      return undefined;
  }
}
