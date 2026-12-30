// Tab, tab con và ô lọc Trạng thái của danh sách đơn, tên và thứ tự như Nhanh (plan việc 1). Mỗi mục là một lát cắt: các
// nhãn của máy chủ, riêng đơn đã hủy chia tiếp theo loại hủy.
import type { ListOrdersData, OrderCancelKind, OrderCounts, OrderLabel } from "../../api";
import { PAY_DEMO } from "../payments/pendingApi";
import { CANCEL_KIND_TEXT, LABEL_TEXT } from "./labels";

export interface Slice {
  labels: readonly OrderLabel[];
  /** Có thì đơn đã hủy chỉ lấy các loại này. */
  kinds?: readonly OrderCancelKind[];
  /** Đơn chờ khách chuyển khoản: nhãn awaiting_payment chưa có trong hợp đồng nên không nằm ở `labels`. */
  awaitingPayment?: true;
}
export interface SubTab {
  key: string;
  text: string;
  /** Không có cả slice lẫn view: mục còn khóa. */
  slice?: Slice;
  /** Danh sách riêng, không phải lát cắt của danh sách đơn. */
  view?: "callbacks" | "stuck" | "incidents";
}
export interface Tab extends SubTab {
  subs?: readonly SubTab[];
}

export const AWAITING_PAYMENT: Slice = { labels: [], awaitingPayment: true };

export const TABS: readonly Tab[] = [
  { key: "all", text: "Tất cả", slice: { labels: [] } },
  { key: "cho-tien", text: "Xác nhận thanh toán", ...(PAY_DEMO ? { slice: AWAITING_PAYMENT } : {}) },
  {
    key: "confirm",
    text: "Xác nhận",
    slice: { labels: ["new", "awaiting_customer", "awaiting_discount_approval", "draft"] },
  },
  {
    key: "pack",
    text: "In & đóng gói",
    slice: { labels: ["confirmed", "packing", "packed"] },
    subs: [
      { key: "in", text: "In vận đơn", slice: { labels: ["confirmed"] } },
      { key: "dong", text: "Đóng gói", slice: { labels: ["packing"] } },
      { key: "xong", text: "Đơn đã đóng gói", slice: { labels: ["packed"] } },
    ],
  },
  { key: "ship", text: "Đang chuyển", slice: { labels: ["sending", "awaiting_pickup", "shipping"] } },
  {
    key: "todo",
    text: "Cần xử lý",
    slice: {
      labels: ["delivery_failed", "cancel_requested", "returning", "out_of_stock", "cancelled"],
      kinds: ["carrier", "out_of_stock"],
    },
    subs: [
      { key: "xu-ly", text: "Cần xử lý", slice: { labels: ["delivery_failed", "cancel_requested"] } },
      { key: "goi-lai", text: "Cần gọi lại", view: "callbacks" },
      { key: "hvc-huy", text: "HVC hủy đơn", slice: { labels: ["cancelled"], kinds: ["carrier"] } },
      { key: "vuot-can", text: "Vượt cân" },
      { key: "hoan", text: "Xác nhận hoàn", slice: { labels: ["returning"] } },
      { key: "cham", text: "Chuyển chậm", view: "stuck" },
      { key: "het", text: "Hết hàng", slice: { labels: ["out_of_stock", "cancelled"], kinds: ["out_of_stock"] } },
      { key: "dat-truoc", text: "Đơn đặt trước" },
      { key: "su-co", text: "Sự cố giao hàng", view: "incidents" },
    ],
  },
  { key: "tien", text: "Thanh toán" },
  { key: "khieu-nai", text: "Khiếu nại" },
  { key: "gh1p", text: "GH1P" },
];

const one = (l: OrderLabel, ...more: OrderLabel[]) => ({
  key: l,
  text: LABEL_TEXT[l],
  slice: { labels: [l, ...more] },
});
const cancelled = (k: OrderCancelKind) => ({
  key: `huy-${k}`,
  text: k === "out_of_stock" ? "Hết hàng (đã hủy)" : CANCEL_KIND_TEXT[k],
  slice: { labels: ["cancelled" as const], kinds: [k] },
});
/** Ô lọc Trạng thái: từng trạng thái một, theo đường đi của đơn. */
export const STATUS_FILTERS: readonly Required<Omit<SubTab, "view">>[] = [
  // Tên trạng thái của Nhanh: nháp, chờ chuyển khoản và chờ duyệt giảm giá nằm trong Mới; đơn đang gửi hãng nằm trong Đã xác nhận.
  one("new", "draft", "awaiting_payment", "awaiting_discount_approval"),
  ...(["awaiting_customer", "out_of_stock"] as const).map((l) => one(l)),
  one("confirmed", "sending"),
  ...(["packing", "packed", "awaiting_pickup", "shipping"] as const).map((l) => one(l)),
  ...(["delivered", "delivery_failed", "returning", "returned", "cancel_requested"] as const).map((l) => one(l)),
  ...(["customer", "out_of_stock", "system", "carrier"] as const).map(cancelled),
];

/** Số đếm của máy chủ; nhãn để chữ thường vì có nhãn chưa có trong hợp đồng. */
type Counts = Pick<OrderCounts, "total" | "cancelKinds"> & {
  labels: readonly { label: string; count: number }[];
};

export function sliceCount(c: Counts, s: Slice): number {
  if (s.awaitingPayment === true) return c.labels.find((x) => x.label === "awaiting_payment")?.count ?? 0;
  if (s.labels.length === 0) return c.total;
  return s.labels.reduce((n, l) => {
    if (l === "cancelled" && s.kinds !== undefined) {
      return n + c.cancelKinds.reduce((m, k) => m + (s.kinds?.includes(k.kind) === true ? k.count : 0), 0);
    }
    return n + (c.labels.find((x) => x.label === l)?.count ?? 0);
  }, 0);
}

export const sliceQuery = (s: Slice): Pick<NonNullable<ListOrdersData["query"]>, "label" | "cancelKind"> => ({
  ...(s.labels.length === 0 ? {} : { label: [...s.labels] }),
  ...(s.kinds === undefined ? {} : { cancelKind: [...s.kinds] }),
});
