// Bộ lọc "đơn của một ô báo cáo": màn Báo cáo viết vào đường link, màn Đơn đọc ra. Hai màn không nhập từ nhau nên quy
// ước nằm ở đây. Chỉ nhập kiểu: qa/ (chạy lúc nạp cấu hình Vite) cũng dùng.

import type { ListOrdersData } from "../api";

/** 17 cột trạng thái của chế độ chi tiết, đúng thứ tự của Nhanh (bỏ "Đang xác nhận"). */
export const STATUS_COLS = [
  "new",
  "awaiting",
  "confirmed",
  "out_of_stock",
  "transfer",
  "packing",
  "packed",
  "awaiting_pickup",
  "shipping",
  "delivered",
  "failed",
  "cancel_customer",
  "cancel_system",
  "cancel_carrier",
  "returning",
  "return_confirm",
  "returned",
] as const;
export type StatusCol = (typeof STATUS_COLS)[number];

export const STATUS_COL_TEXT: Readonly<Record<StatusCol, string>> = {
  new: "Mới",
  awaiting: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  out_of_stock: "Hết hàng",
  transfer: "Đổi kho hàng",
  packing: "Đang đóng gói",
  packed: "Đã đóng gói",
  awaiting_pickup: "Chờ thu gom",
  shipping: "Đang chuyển",
  delivered: "Thành công",
  failed: "Thất bại",
  cancel_customer: "Khách hủy",
  cancel_system: "Hệ thống hủy",
  cancel_carrier: "HVC hủy",
  returning: "Đang hoàn",
  return_confirm: "Xác nhận hoàn",
  returned: "Đã hoàn",
};

/** Bảy cột rút gọn và các trạng thái mỗi cột gộp (mục Chú ý của Nhanh). */
export const STATUS_GROUPS = {
  confirm: { text: "Xác nhận", cols: ["new", "awaiting"] },
  pack: { text: "Đóng gói", cols: ["confirmed", "packing", "packed", "transfer"] },
  ship: { text: "Đang chuyển", cols: ["awaiting_pickup", "shipping"] },
  failed: { text: "Thất bại", cols: ["failed"] },
  done: { text: "Thành công", cols: ["delivered"] },
  cancel: { text: "Hủy", cols: ["out_of_stock", "cancel_customer", "cancel_system", "cancel_carrier"] },
  return: { text: "Chuyển hoàn", cols: ["returning", "return_confirm", "returned"] },
} as const satisfies Record<string, { text: string; cols: readonly StatusCol[] }>;
export type StatusGroupKey = keyof typeof STATUS_GROUPS;
/** Thứ tự cột rút gọn. */
export const STATUS_GROUP_KEYS: readonly StatusGroupKey[] = [
  "confirm",
  "pack",
  "ship",
  "failed",
  "done",
  "cancel",
  "return",
];

/** Đơn hoàn hủy: cả nhóm Hủy và cả nhóm Chuyển hoàn. */
export const LOST_COLS: readonly StatusCol[] = [...STATUS_GROUPS.cancel.cols, ...STATUS_GROUPS.return.cols];
export const KEPT_COLS: readonly StatusCol[] = STATUS_COLS.filter((c) => !LOST_COLS.includes(c));

export const DATE_BASES = ["created", "handed_over", "delivered"] as const;
export type DateBasis = (typeof DATE_BASES)[number];
export const DATE_BASIS_TEXT: Readonly<Record<DateBasis, string>> = {
  created: "Ngày tạo",
  handed_over: "Ngày gửi hãng vận chuyển",
  delivered: "Ngày giao hàng",
};

/** Kênh bán của đơn (order.channel). */
export const ORDER_CHANNEL_TEXT: Readonly<Record<string, string>> = {
  facebook: "Facebook",
  web: "Website",
  zalo: "Zalo",
  manual: "Nhập tay",
  // Hóa đơn bán tại quầy là đơn kênh Cửa hàng (docs/plan/kenh-ban.md, việc A8).
  store: "Cửa hàng",
};

/** Đơn chưa có nhân viên phụ trách. */
export const NO_STAFF = "none";
/** Đơn không rõ nguồn. */
export const NO_SOURCE = "none";

export interface OrderReportFilter {
  cols: readonly StatusCol[];
  basis: DateBasis;
  /** "2026-12-25", giờ Việt Nam, tính cả hai đầu. */
  from: string;
  to: string;
  warehouseId?: string | undefined;
  /** Mã nhân viên, hay NO_STAFF. */
  careBy?: string | undefined;
  /** Mã nguồn đơn, hay NO_SOURCE. */
  sourceId?: string | undefined;
  channel?: string | undefined;
  pageId?: string | undefined;
}

/** Trường không bắt buộc và tên tham số của nó. */
const OPTIONAL = [
  ["warehouseId", "bcKho"],
  ["careBy", "bcNv"],
  ["sourceId", "bcNguon"],
  ["channel", "bcKenh"],
  ["pageId", "bcTrang"],
] as const;

/** Mọi tham số của bộ lọc này trên đường link: bỏ lọc là bỏ hết. */
export const ORDER_REPORT_KEYS = ["bcCot", "bcMoc", "bcTu", "bcDen", ...OPTIONAL.map(([, key]) => key)] as const;

/** Đường tới danh sách đơn của một ô báo cáo. */
export function orderReportLink(f: OrderReportFilter): string {
  const sp = new URLSearchParams({ bcCot: f.cols.join(","), bcMoc: f.basis, bcTu: f.from, bcDen: f.to });
  for (const [field, key] of OPTIONAL) {
    const v = f[field];
    if (v !== undefined && v !== "") sp.set(key, v);
  }
  return `/don?${sp.toString()}`;
}

/** Đọc bộ lọc trên đường link; thiếu hay sai thì không lọc. */
export function readOrderReport(sp: URLSearchParams): OrderReportFilter | undefined {
  const names = (sp.get("bcCot") ?? "").split(",");
  const cols = STATUS_COLS.filter((c) => names.includes(c));
  const basis = DATE_BASES.find((b) => b === sp.get("bcMoc"));
  const from = sp.get("bcTu") ?? "";
  const to = sp.get("bcDen") ?? "";
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (cols.length === 0 || basis === undefined || !day.test(from) || !day.test(to)) return undefined;
  const found: OrderReportFilter = { cols, basis, from, to };
  for (const [field, key] of OPTIONAL) found[field] = sp.get(key) ?? undefined;
  return found;
}

/** Các trạng thái đang lọc, nói bằng tên cột của báo cáo. */
export function statusColsText(cols: readonly StatusCol[]): string {
  const same = (other: readonly StatusCol[]) => other.length === cols.length && other.every((c) => cols.includes(c));
  if (same(STATUS_COLS)) return "Mọi trạng thái";
  if (same(LOST_COLS)) return "Hoàn hủy";
  if (same(KEPT_COLS)) return "Trừ hoàn hủy";
  const group = Object.values(STATUS_GROUPS).find((g) => same(g.cols));
  return group?.text ?? cols.map((c) => STATUS_COL_TEXT[c]).join(", ");
}

/** Bộ lọc của một ô báo cáo trên listOrders, countOrders. */
export type ReportListQuery = Pick<
  NonNullable<ListOrdersData["query"]>,
  | "warehouseId"
  | "trafficSourceId"
  | "noTrafficSource"
  | "channel"
  | "careBy"
  | "unassigned"
  | "pageId"
  | "reportColumn"
  | "dateBasis"
  | "reportFrom"
  | "reportTo"
>;
export function reportListQuery(f: OrderReportFilter): ReportListQuery {
  return {
    reportColumn: [...f.cols],
    dateBasis: f.basis,
    reportFrom: f.from,
    reportTo: f.to,
    ...(f.warehouseId === undefined ? {} : { warehouseId: f.warehouseId }),
    ...(f.sourceId === undefined
      ? {}
      : f.sourceId === NO_SOURCE
        ? { noTrafficSource: true }
        : { trafficSourceId: [f.sourceId] }),
    ...(f.channel === undefined ? {} : { channel: [f.channel] }),
    ...(f.careBy === undefined ? {} : f.careBy === NO_STAFF ? { unassigned: true } : { careBy: f.careBy }),
    ...(f.pageId === undefined ? {} : { pageId: f.pageId }),
  };
}
