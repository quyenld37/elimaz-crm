// Bộ dữ liệu khó của trang khung (Task 716; danh sách bắt buộc trong tệp yêu cầu 18/12): tên 120 ký tự có dấu, chuỗi 60
// ký tự không dấu cách, tên có emoji, địa chỉ 3 dòng, ghi chú nhiều đoạn, tiền 0 / âm / 1.234.567.890 đ, số lượng 0 và
// 99.999, 0 / 1 / 523 dòng, còn trang sau, sản phẩm 60 biến thể, 10+ nhãn, không ảnh / ảnh dọc / ảnh ngang.
// Bịa hoàn toàn, không có dữ liệu khách thật.
import {
  ORDER_TOTAL as MAU_ORDER_TOTAL,
  PAID_LABEL as MAU_PAID,
  makeOrders as makeMauOrders,
  statusOf as mauStatusOf,
} from "../mau1812/data";
import type { Hue } from "../shared/khung";
import type { OrderLabel } from "../api";
import { HARD_COUNT, HARD_MONEY, HARD_NAME_60 } from "../../qa/hardData.ts";

/** 120 ký tự có dấu, có dấu cách (xuống dòng được). */
export const NAME_120 =
  "Đầm suông công sở cổ vuông tay lỡ phối nút ngọc trai dáng dài qua gối màu be sữa kèm thắt lưng da mảnh bản giới hạn";
export const NAME_EMOJI = "Áo thun 🌸 Hoa Nhí ✨ bản Tết 🧧 (hàng về 20/12)";
export const NOSPACE_60 = HARD_NAME_60;
export const ADDRESS_3 =
  "Kiot 14–15 tầng 2 chợ Hàn, 119 Trần Phú, phường Hải Châu 1, quận Hải Châu\nGửi bảo vệ cổng số 3 nếu không có người nhận\nĐà Nẵng";
export const NOTE_MULTI =
  "Khách hẹn giao giờ hành chính, gọi trước 15 phút.\n\nĐã cọc 30% qua chuyển khoản ngày 16/12; phần còn lại thu COD.\n\nNếu khách không nghe máy hai lần thì để lại ở bảo vệ, chụp ảnh gửi Zalo shop.";
export const TAGS_12 = [
  "Khách sỉ",
  "VIP",
  "Hay đổi size",
  "Đà Nẵng",
  "Zalo",
  "Đặt hộ",
  "Sinh nhật tháng 12",
  "Hoàn 2 lần",
  "Thích màu be",
  "Không gọi sau 21h",
  "CTV giới thiệu",
  "Mua Tết",
];

function svg(w: number, h: number, a: string, b: string): string {
  const s = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(w)}" height="${String(h)}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="50%" cy="38%" r="18%" fill="#ffffff" fill-opacity=".55"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(s)}`;
}

export const IMG_PORTRAIT = svg(60, 120, "#e8d5c0", "#a8724a");
export const IMG_LANDSCAPE = svg(160, 80, "#c9d8f0", "#1b3a8a");
export const IMG_SQUARE = svg(80, 80, "#f5e3e8", "#b04a6a");
export const IMG_BROKEN = "data:image/png;base64,không-phải-ảnh";

export interface DemoOrder {
  id: string;
  code: string;
  customer: string;
  phone: string;
  items: string[];
  qty: number;
  channel: string;
  total: number;
  paid: string;
  label: OrderLabel;
  at: string;
  tags: string[];
  note?: string;
  address: string;
  image?: string;
  /** Dữ liệu của màn mẫu (?du=mau): chữ và sắc trạng thái, giờ đã viết sẵn. */
  status?: { text: string; hue: Hue };
  timeText?: string;
}

const CUSTOMERS = [
  "Nguyễn Thị Phương Thảo",
  NAME_120,
  "Lê Hoàng Bảo Ngọc (chị Ngọc – khách sỉ Đà Nẵng, hay đặt qua Zalo)",
  NOSPACE_60,
  "Phạm Thu Hà 🌷",
  "Võ Ngọc Khánh Linh",
  "Bùi Quang Huy",
  "Tôn Nữ Hoàng Mai Phương",
];
const PRODUCTS = [
  NAME_120,
  "Áo sơ mi lụa",
  NOSPACE_60,
  NAME_EMOJI,
  "Chân váy xếp ly dáng dài lưng cao có lót trong chống xuyên thấu",
  "Quần ống rộng",
];
const LABELS: OrderLabel[] = [
  "new",
  "awaiting_discount_approval",
  "awaiting_customer",
  "out_of_stock",
  "confirmed",
  "packing",
  "packed",
  "sending",
  "awaiting_pickup",
  "shipping",
  "delivery_failed",
  "returning",
  "cancel_requested",
  "cancelled",
  "delivered",
  "returned",
  "draft",
];
const TOTALS = [489_000, 0, -489_000, HARD_MONEY, 1_250_000, 12_450_000, 345_000, 99_999_000];
const IMAGES = ["", IMG_PORTRAIT, IMG_LANDSCAPE, IMG_SQUARE, IMG_BROKEN];

function pick<T>(list: readonly T[], i: number): T {
  const v = list[i % list.length];
  if (v === undefined) throw new Error("danh sách rỗng");
  return v;
}

/** Tổng số đơn giả (hơn 500: có nhiều trang ở mọi cỡ trang). */
export const ORDER_TOTAL = 523;

export function makeOrder(i: number): DemoOrder {
  const more = [0, 2, 0, 1, 11, 0, 3][i % 7] ?? 0;
  const items = Array.from({ length: more + 1 }, (_, k) => pick(PRODUCTS, i + k * 2));
  const o: DemoOrder = {
    id: `o${String(i + 1)}`,
    code: `DH2412-${String(99_871 - i).padStart(5, "0")}`,
    customer: pick(CUSTOMERS, i),
    phone: `09${String(10 + (i % 89))}${String(100_000 + ((i * 7919) % 899_999))}`,
    items,
    qty: i === 3 ? HARD_COUNT : i === 5 ? 0 : more + 1,
    channel: pick(["Website", "Facebook", "Zalo", "Tại cửa hàng", "TikTok Shop"], i),
    total: pick(TOTALS, i),
    paid: pick(["COD", "Đã chuyển khoản", "Cọc 30%"], i),
    label: pick(LABELS, i),
    at: new Date(Date.UTC(2026, 11, 18, 7, 0) - i * 47 * 60_000).toISOString(),
    tags: i % 4 === 0 ? TAGS_12 : TAGS_12.slice(0, i % 3),
    address: i % 3 === 0 ? ADDRESS_3 : "12 ngõ 45 Trần Duy Hưng, Trung Hòa, Cầu Giấy, Hà Nội",
    image: pick(IMAGES, i),
  };
  if (i % 4 === 1) o.note = NOTE_MULTI;
  return o;
}

/** Một trang đơn giả: máy chủ thật trả theo con trỏ; ở đây cắt mảng. */
export function orderPage(page: number, size: number, total = ORDER_TOTAL): DemoOrder[] {
  const from = page * size;
  return Array.from({ length: Math.max(0, Math.min(size, total - from)) }, (_, k) => makeOrder(from + k));
}

/** Sản phẩm 60 biến thể (6 màu × 10 size) cho Lên đơn. */
export const VARIANTS_60 = ["Be sữa", "Đen", "Trắng ngà", "Xanh navy", "Hồng phấn", "Nâu tây"].flatMap((c) =>
  ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "35", "36"].map((s) => `${c} · ${s}`),
);

/** 25 đơn của màn Đơn mẫu (mau1812, Task 715), cùng thứ tự: trang khung `?du=mau` dùng để so kiểu dáng với mẫu. */
export const MAU_TOTAL = MAU_ORDER_TOTAL;
export function mauOrders(): DemoOrder[] {
  return makeMauOrders(25).map((o) => {
    const st = mauStatusOf(o.status);
    return {
      id: o.code,
      code: o.code,
      customer: o.customer,
      phone: o.phone,
      items: [o.firstItem, ...Array.from({ length: o.moreItems }, (_, k) => `Sản phẩm ${String(k + 2)}`)],
      qty: o.qty,
      channel: o.channel,
      total: o.total,
      paid: MAU_PAID[o.paid],
      label: "new",
      at: "2026-12-18T07:00:00Z",
      tags: [],
      address: "Kiot 14–15 chợ Hàn, 119 Trần Phú, Hải Châu, Đà Nẵng",
      status: { text: st.label, hue: st.tone },
      timeText: o.time,
      ...(o.note === undefined ? {} : { note: o.note }),
    };
  });
}
