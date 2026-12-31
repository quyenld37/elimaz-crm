// Bộ lọc của danh sách đơn đến từ link (Tổng quan bấm số, bấm kênh, bấm ngày). Chỉ đọc từ địa chỉ, gỡ được bằng chip.
// createdFrom, createdTo trên địa chỉ là ngày "YYYY-MM-DD" theo giờ Việt Nam, tính cả hai đầu.
import type { OrderChannel, OrderStatusGroup, OrderType } from "../../api";
import { DAY_MS } from "../../shared/khung";

const STATUS_GROUP_TEXT: Readonly<Record<OrderStatusGroup, string>> = {
  new: "Đơn mới / Chờ xử lý",
  packing: "Đang đóng gói",
  shipping: "Đang chuyển",
  cancelled_returned: "Đơn hoàn hủy",
};
const ORDER_TYPE_TEXT: Readonly<Record<OrderType, string>> = {
  ship: "Đơn giao hàng",
  exchange: "Đơn đổi",
  customer_return: "Khách trả hàng",
};
/** Tên kênh như bảng Kênh bán của Tổng quan. */
const CHANNEL_TEXT = {
  manual: "Admin",
  facebook: "Facebook",
  zalo: "Zalo",
  web: "Website",
  store: "Cửa hàng",
} as const;

export interface LinkFilters {
  statusGroup?: OrderStatusGroup;
  createdFrom?: string;
  createdTo?: string;
  orderType?: OrderType;
  channel?: keyof typeof CHANNEL_TEXT;
}

const STATUS_GROUPS = ["new", "packing", "shipping", "cancelled_returned"] as const;
const ORDER_TYPES = ["ship", "exchange", "customer_return"] as const;
const CHANNELS = ["manual", "facebook", "zalo", "web", "store"] as const satisfies readonly OrderChannel[];

const startOf = (day: string) => Date.parse(`${day}T00:00:00+07:00`);

/** Ngày có thật trên lịch: "2026-02-30" bị Date đẩy sang tháng 3 nên không khớp lại. */
const isDay = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const ms = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(s);
};

export function linkFilters(sp: URLSearchParams): LinkFilters {
  const statusGroup = STATUS_GROUPS.find((x) => x === sp.get("statusGroup"));
  const orderType = ORDER_TYPES.find((x) => x === sp.get("orderType"));
  const channel = CHANNELS.find((x) => x === sp.get("channel"));
  const from = sp.get("createdFrom") ?? "";
  const to = sp.get("createdTo") ?? "";
  return {
    ...(statusGroup === undefined ? {} : { statusGroup }),
    ...(isDay(from) ? { createdFrom: from } : {}),
    ...(isDay(to) ? { createdTo: to } : {}),
    ...(orderType === undefined ? {} : { orderType }),
    ...(channel === undefined ? {} : { channel }),
  };
}

/** Phần gửi lên API của listOrders, countOrders. createdTo của API không tính mốc cuối, nên là 0 giờ ngày hôm sau. */
export function linkQuery(f: LinkFilters) {
  return {
    ...(f.createdFrom === undefined ? {} : { createdFrom: new Date(startOf(f.createdFrom)).toISOString() }),
    ...(f.createdTo === undefined ? {} : { createdTo: new Date(startOf(f.createdTo) + DAY_MS).toISOString() }),
    ...(f.statusGroup === undefined ? {} : { statusGroup: f.statusGroup }),
    ...(f.orderType === undefined ? {} : { orderType: f.orderType }),
    ...(f.channel === undefined ? {} : { channel: [f.channel] }),
  };
}

const dayMonth = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;

/** Chữ của khoảng ngày đang lọc; rỗng khi không lọc ngày. */
export function linkDaysText(f: LinkFilters): string {
  const { createdFrom: a, createdTo: b } = f;
  if (a !== undefined && b !== undefined) return a === b ? dayMonth(a) : `${dayMonth(a)} – ${dayMonth(b)}`;
  if (a !== undefined) return `từ ${dayMonth(a)}`;
  return b === undefined ? "" : `đến ${dayMonth(b)}`;
}

/** Chip bộ lọc từ link; khoảng ngày là một chip. `key` là tham số trên địa chỉ để gỡ. */
export function linkChips(f: LinkFilters): { key: string; text: string }[] {
  const days = linkDaysText(f);
  return [
    f.statusGroup !== undefined && { key: "statusGroup", text: STATUS_GROUP_TEXT[f.statusGroup] },
    days !== "" && { key: "createdFrom", text: `Ngày tạo ${days}` },
    f.orderType !== undefined && { key: "orderType", text: ORDER_TYPE_TEXT[f.orderType] },
    f.channel !== undefined && { key: "channel", text: `Kênh: ${CHANNEL_TEXT[f.channel]}` },
  ].filter((x) => x !== false);
}
