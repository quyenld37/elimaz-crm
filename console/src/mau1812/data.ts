// Dữ liệu giả của trang mẫu (Task 715). Bịa hoàn toàn, không có dữ liệu khách thật. Cố ý khó: tên sản phẩm và tên
// khách tiếng Việt rất dài, một chuỗi dài không dấu cách (qa/hardData.ts), số tiền lớn, nhiều trạng thái.
import { HARD_NAME_60 } from "../../qa/hardData.ts";

export type Huong = "a" | "b" | "c";
export type Man = "don" | "khach" | "sp" | "chat";
export type TrangThai = "thuong" | "rong" | "loi" | "tai";

export type Tone = "gray" | "blue" | "amber" | "green" | "red" | "violet" | "orange" | "cyan";

export interface OrderStatus {
  key: string;
  label: string;
  tone: Tone;
  count: number;
}

export const ORDER_STATUSES: OrderStatus[] = [
  { key: "cho", label: "Chờ xác nhận", tone: "amber", count: 37 },
  { key: "dong", label: "Đang đóng gói", tone: "violet", count: 12 },
  { key: "giao", label: "Đang giao", tone: "blue", count: 86 },
  { key: "xong", label: "Đã giao", tone: "green", count: 1102 },
  { key: "loi", label: "Giao lỗi", tone: "red", count: 4 },
  { key: "hoan", label: "Hoàn trả", tone: "orange", count: 9 },
  { key: "huy", label: "Đã hủy", tone: "gray", count: 34 },
];
export const ORDER_TOTAL = ORDER_STATUSES.reduce((s, x) => s + x.count, 0);

export function statusOf(key: string): OrderStatus {
  return ORDER_STATUSES.find((s) => s.key === key) ?? { key, label: key, tone: "gray", count: 0 };
}

const PRODUCTS = [
  "Đầm suông công sở cổ vuông tay lỡ phối nút ngọc trai dáng dài qua gối màu be sữa",
  "Áo sơ mi lụa",
  "Chân váy xếp ly dáng dài lưng cao có lót trong chống xuyên thấu",
  "Quần ống rộng",
  "Set áo blazer kèm quần âu cạp cao phong cách Hàn Quốc thanh lịch đi làm đi tiệc",
  "Áo len cổ lọ",
  "Đầm maxi hoa nhí",
  HARD_NAME_60,
];

const CUSTOMERS = [
  "Nguyễn Thị Phương Thảo",
  "Trần Minh Anh",
  "Lê Hoàng Bảo Ngọc (chị Ngọc – khách sỉ Đà Nẵng, hay đặt qua Zalo)",
  "Phạm Thu Hà",
  "Võ Ngọc Khánh Linh",
  "Đặng Thị Mỹ Duyên",
  "Bùi Quang Huy",
  "Hoàng Yến",
  "Tôn Nữ Hoàng Mai Phương",
  "Ngô Thanh Tâm",
];

const CHANNELS = ["Website", "Facebook", "Zalo", "Tại cửa hàng", "TikTok Shop"];
const STATUS_ROTATION = ["cho", "cho", "dong", "giao", "xong", "giao", "xong", "loi", "hoan", "xong", "huy", "xong"];

export interface Order {
  code: string;
  customer: string;
  phone: string;
  firstItem: string;
  moreItems: number;
  qty: number;
  channel: string;
  total: number;
  paid: "cod" | "da-tt" | "mot-phan";
  status: string;
  time: string;
  note?: string;
}

function pick<T>(list: T[], i: number): T {
  const v = list[i % list.length];
  if (v === undefined) throw new Error("danh sách rỗng");
  return v;
}

export function makeOrders(n: number): Order[] {
  return Array.from({ length: n }, (_, i) => {
    const more = [0, 2, 0, 1, 5, 0, 0, 3][i % 8] ?? 0;
    const qty = more + 1 + (i % 3 === 0 ? 1 : 0);
    const total = [489_000, 1_250_000, 2_980_000, 345_000, 12_450_000, 780_000, 1_234_567_890, 655_000][i % 8] ?? 0;
    const order: Order = {
      code: `DH2412-${String(871 - i).padStart(5, "0")}`,
      customer: pick(CUSTOMERS, i),
      phone: `09${String(12 + (i % 80))} ••• ${String(100 + ((i * 37) % 900))}`,
      firstItem: pick(PRODUCTS, i * 3),
      moreItems: more,
      qty,
      channel: pick(CHANNELS, i),
      total,
      paid: i % 4 === 1 ? "da-tt" : i % 7 === 3 ? "mot-phan" : "cod",
      status: pick(STATUS_ROTATION, i),
      time:
        i < 6
          ? `${String(14 - i)}:${String((i * 17) % 60).padStart(2, "0")} hôm nay`
          : `${String(17 - (i % 9))}/12 · 0${String(9 - (i % 9))}:15`,
    };
    if (i % 5 === 2) order.note = "Giao giờ hành chính, gọi trước 15 phút";
    return order;
  });
}

export const PAID_LABEL: Record<Order["paid"], string> = {
  cod: "COD",
  "da-tt": "Đã chuyển khoản",
  "mot-phan": "Cọc 30%",
};

export function money(n: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(n)} ₫`;
}

export function count(n: number): string {
  return new Intl.NumberFormat("vi-VN").format(n);
}

// ---- Khách hàng
export const CUSTOMER = {
  name: "Lê Hoàng Bảo Ngọc (chị Ngọc – khách sỉ Đà Nẵng, hay đặt qua Zalo)",
  initials: "BN",
  code: "KH-004211",
  phone: "0905 ••• 218",
  email: "baongoc.sidanang@example.com",
  since: "03/2023",
  tags: ["Khách sỉ", "VIP", "Hay đổi size"],
  group: "Sỉ cấp 2 — chiết khấu 12%",
  owner: "Hồ Thị Lan (CSKH)",
  stats: [
    { label: "Tổng chi", value: money(148_250_000), hint: "trong 21 tháng" },
    { label: "Số đơn", value: "137", hint: "3 đang xử lý" },
    { label: "Giá trị TB", value: money(1_082_117), hint: "+8% so với quý trước" },
    { label: "Tỉ lệ hoàn", value: "6,5%", hint: "9 đơn hoàn", warn: true },
  ],
  addresses: [
    {
      label: "Mặc định · Cửa hàng",
      line: "Kiot 14–15 chợ Hàn, 119 Trần Phú, phường Hải Châu 1, quận Hải Châu, Đà Nẵng",
    },
    { label: "Nhà riêng", line: "K82/17 Nguyễn Chí Thanh, phường Thạch Thang, quận Hải Châu, Đà Nẵng" },
    { label: "Kho gửi hàng", line: "Lô B3-12 KCN Hòa Khánh mở rộng, quận Liên Chiểu, Đà Nẵng" },
  ],
  notes: [
    {
      who: "Hồ Thị Lan",
      when: "2 ngày trước",
      text: "Khách muốn lấy thêm 30 chiếc đầm be size M cho đợt Tết, chờ hàng về 26/12.",
    },
    {
      who: "Trần Văn Khoa",
      when: "15/11",
      text: "Đã đổi size L → M cho đơn DH2411-00412, khách tự chịu phí ship chiều về.",
    },
  ],
  activity: [
    { when: "Hôm nay 09:12", text: "Nhắn Zalo: hỏi lịch về hàng đầm maxi hoa nhí", tone: "blue" },
    { when: "Hôm qua 16:40", text: "Đơn DH2412-00866 chuyển Đang giao (GHN)", tone: "violet" },
    { when: "14/12 10:05", text: "Thanh toán chuyển khoản 12.450.000 ₫", tone: "green" },
    { when: "09/12 08:30", text: "Hoàn 2 sản phẩm của đơn DH2412-00702: lỗi đường may", tone: "orange" },
  ] satisfies { when: string; text: string; tone: Tone }[],
};

// ---- Sản phẩm
export const PRODUCT = {
  name: "Đầm suông công sở cổ vuông tay lỡ phối nút ngọc trai dáng dài qua gối",
  sku: "DSCS-2412",
  category: "Đầm › Đầm công sở",
  price: 689_000,
  compareAt: 890_000,
  cost: 312_000,
  description:
    "Chất liệu tuyết mưa cao cấp, đứng form, không nhăn. Cổ vuông tôn xương quai xanh, tay lỡ che bắp tay. Nút ngọc trai đính tay từng chiếc.",
};

export const COLORS = ["Be sữa", "Đen", "Xanh rêu"];
export const SIZES = ["S", "M", "L", "XL"];

export interface Variant {
  sku: string;
  color: string;
  size: string;
  price: number;
  stock: number;
  barcode: string;
  on: boolean;
}

export function makeVariants(): Variant[] {
  const out: Variant[] = [];
  COLORS.forEach((color, ci) => {
    SIZES.forEach((size, si) => {
      const i = ci * SIZES.length + si;
      out.push({
        sku: `DSCS-2412-${["BE", "DE", "XR"][ci] ?? "X"}-${size}`,
        color,
        size,
        price: size === "XL" ? 719_000 : 689_000,
        stock: [24, 41, 3, 0, 18, 22, 7, 0, 9, 12, 1, 0][i] ?? 0,
        barcode: `893850${String(412_000 + i * 7)}`,
        on: !(ci === 2 && size === "XL"),
      });
    });
  });
  return out;
}

// ---- Hộp chat (chủ shop 18/12: xem thêm màn chat và danh sách sản phẩm để đánh giá màu toàn cảnh).
export type Kenh = "Facebook" | "Zalo" | "Website" | "TikTok Shop";

export interface Chat {
  name: string;
  kenh: Kenh;
  last: string;
  time: string;
  unread: number;
  waitMin?: number;
  tag?: string;
}

export const CHATS: Chat[] = [
  {
    name: CUSTOMERS[0] ?? "",
    kenh: "Facebook",
    last: "Chị ơi mẫu đầm be sữa size M còn không ạ, em lấy 2 cái",
    time: "14:05",
    unread: 3,
    waitMin: 25,
    tag: "Hỏi hàng",
  },
  {
    name: CUSTOMERS[2] ?? "",
    kenh: "Zalo",
    last: "Gửi chị danh sách sỉ tuần này nhé, 48 cái chia 4 màu",
    time: "13:58",
    unread: 1,
    waitMin: 8,
    tag: "Khách sỉ",
  },
  {
    name: CUSTOMERS[1] ?? "",
    kenh: "Website",
    last: "Đơn của em giao tới đâu rồi ạ?",
    time: "13:40",
    unread: 0,
    tag: "Hỏi đơn",
  },
  {
    name: CUSTOMERS[4] ?? "",
    kenh: "TikTok Shop",
    last: "Bạn: Dạ shop đã gửi mã giảm giá TET2025 cho chị rồi ạ",
    time: "12:12",
    unread: 0,
  },
  { name: CUSTOMERS[3] ?? "", kenh: "Facebook", last: "Cảm ơn shop, áo đẹp lắm 😍", time: "11:30", unread: 0 },
  {
    name: CUSTOMERS[5] ?? "",
    kenh: "Zalo",
    last: "Cho chị đổi size L sang M được không em",
    time: "10:02",
    unread: 2,
    waitMin: 240,
    tag: "Đổi hàng",
  },
  {
    name: CUSTOMERS[8] ?? "",
    kenh: "Facebook",
    last: "Bạn: Dạ chị chuyển khoản theo số này giúp em",
    time: "Hôm qua",
    unread: 0,
  },
  {
    name: CUSTOMERS[6] ?? "",
    kenh: "Website",
    last: "Shop có ship hỏa tốc nội thành không?",
    time: "Hôm qua",
    unread: 0,
  },
  { name: CUSTOMERS[9] ?? "", kenh: "Zalo", last: "Ok em", time: "16/12", unread: 0 },
];

export interface Tin {
  from: "khach" | "shop" | "he";
  text: string;
  time: string;
  by?: string;
}

export const THREAD: Tin[] = [
  { from: "khach", text: "Chào shop, mẫu đầm suông cổ vuông màu be sữa còn hàng không ạ?", time: "13:52" },
  {
    from: "shop",
    text: "Dạ chào chị Thảo ạ, mẫu này bên em còn đủ size S, M, L chị nhé. Em gửi chị ảnh thật ạ.",
    time: "13:54",
    by: "Lan",
  },
  { from: "shop", text: "@sp", time: "13:54", by: "Lan" },
  { from: "khach", text: "Chị cao 1m58, nặng 50kg thì mặc size nào em?", time: "13:57" },
  { from: "shop", text: "Dạ chị mặc size M vừa đẹp ạ, dáng suông nên thoải mái phần eo.", time: "13:59", by: "Lan" },
  { from: "he", text: "Lan đã chuyển cuộc chat cho Hà (ca chiều)", time: "14:00" },
  {
    from: "khach",
    text: "Chị ơi mẫu đầm be sữa size M còn không ạ, em lấy 2 cái. Giao về Đà Nẵng mất mấy ngày em?",
    time: "14:05",
  },
];

export const QUICK_REPLIES = ["Còn hàng ạ", "Bảng size", "Phí ship", "Số tài khoản", "Cảm ơn chị"];

// ---- Danh sách sản phẩm: nhiều dòng, đủ trạng thái tồn.
export interface SpDong {
  name: string;
  sku: string;
  cat: string;
  variants: number;
  stock: number;
  priceMin: number;
  priceMax: number;
  sold30: number;
  kenh: number;
  trangThai: "ban" | "an" | "nhap";
}

const CATS = [
  "Đầm › Đầm công sở",
  "Áo › Sơ mi",
  "Chân váy",
  "Quần",
  "Set đồ",
  "Áo › Áo len",
  "Đầm › Đầm maxi",
  "Phụ kiện",
];
const SKUS = ["DSCS-2412", "ASML-0912", "CVXL-1103", "QOR-0821", "SBZ-1201", "ALCL-1015", "DMHN-0730", "PKTX-0101"];

export const SP_LIST: SpDong[] = Array.from({ length: 14 }, (_, i) => ({
  name: pick(PRODUCTS, i),
  sku: `${pick(SKUS, i)}${i >= 8 ? "-B" : ""}`,
  cat: pick(CATS, i),
  variants: pick([12, 6, 8, 10, 15, 4, 9, 1], i),
  stock: pick([137, 0, 58, 211, 7, 76, 33, 4, 0, 19, 142, 3, 88, 51], i),
  priceMin: pick([689_000, 459_000, 520_000, 399_000, 1_250_000, 359_000, 590_000, 89_000], i),
  priceMax: pick([689_000, 499_000, 560_000, 399_000, 1_490_000, 359_000, 650_000, 89_000], i),
  sold30: pick([412, 0, 96, 230, 18, 64, 51, 7, 0, 33, 120, 2, 75, 40], i),
  kenh: pick([4, 2, 3, 4, 3, 2, 4, 1], i),
  trangThai: i === 5 ? "an" : i === 11 ? "nhap" : "ban",
}));
