// Luật của màn Yêu cầu về đơn hàng (docs/plan/don-hang.md việc 15): chữ, nút theo trạng thái, giới hạn ô nhập (đúng của
// máy chủ, internal/modules/order/requests_staff.go) và thân gửi đi. Máy chủ vẫn kiểm lại.
import type {
  OrderRequestKind,
  OrderRequestStatus,
  ReplyOrderRequestRequest,
  SetOrderRequestStatusRequest,
} from "../../api";
import type { Hue } from "../../shared/khung";

export const KIND_TEXT: Readonly<Record<OrderRequestKind, string>> = {
  cancel: "Hủy đơn",
  exchange: "Đổi hàng",
  return: "Trả hàng",
  question: "Hỏi về đơn",
};
export const KINDS: readonly OrderRequestKind[] = ["cancel", "exchange", "return", "question"];

export const STATUS_TEXT: Readonly<Record<OrderRequestStatus, string>> = {
  received: "Đã tiếp nhận",
  in_review: "Đang kiểm tra",
  needs_info: "Cần bổ sung",
  confirmed: "Đã xác nhận đổi",
  items_received: "Đã nhận hàng gửi về",
  resolved: "Hoàn tất",
  rejected: "Từ chối",
  cancelled: "Khách đã hủy",
};
export const STATUS_HUE: Readonly<Record<OrderRequestStatus, Hue>> = {
  received: "amber",
  in_review: "violet",
  needs_info: "fuchsia",
  confirmed: "teal",
  items_received: "sky",
  resolved: "green",
  rejected: "red",
  cancelled: "gray",
};

export const OPEN_STATUSES: readonly OrderRequestStatus[] = [
  "received",
  "in_review",
  "needs_info",
  "confirmed",
  "items_received",
];
export const CLOSED_STATUSES: readonly OrderRequestStatus[] = ["resolved", "rejected", "cancelled"];
export const isClosed = (s: OrderRequestStatus) => CLOSED_STATUSES.includes(s);

const REASON_TEXT: Readonly<Record<string, string>> = {
  CHANGED_MIND: "Đổi ý",
  DUPLICATE: "Đặt trùng đơn",
  ADDRESS_CHANGE: "Đổi địa chỉ",
  SIZE: "Không vừa size",
  QUALITY: "Lỗi chất lượng",
  WRONG_ITEM: "Giao nhầm hàng",
  OTHER: "Lý do khác",
  TOO_SMALL: "Chật, nhỏ",
  TOO_LARGE: "Rộng, to",
  FIT: "Không vừa dáng",
  COLOR: "Màu không như ý",
  NOT_AS_PICTURED: "Không giống ảnh",
  DEFECT: "Lỗi sản phẩm",
};
/** Lý do của yêu cầu hay của một món; mã lạ hiện nguyên. */
export const reasonText = (code: string) => REASON_TEXT[code] ?? code;

export interface Action {
  to: OrderRequestStatus;
  text: string;
}

const NEEDS_INFO: Action = { to: "needs_info", text: "Cần bổ sung" };
const CONFIRM: Action = { to: "confirmed", text: "Đồng ý đổi" };
const RESOLVE: Action = { to: "resolved", text: "Hoàn tất" };
const REJECT: Action = { to: "rejected", text: "Từ chối" };

/** Nút của một yêu cầu, theo bảng của plan. */
export function actionsOf(kind: OrderRequestKind, status: OrderRequestStatus): Action[] {
  const confirm = kind === "exchange" ? [CONFIRM] : [];
  switch (status) {
    case "received":
      return [{ to: "in_review", text: "Nhận xử lý" }, NEEDS_INFO, ...confirm, RESOLVE, REJECT];
    case "in_review":
      return [NEEDS_INFO, ...confirm, RESOLVE, REJECT];
    case "needs_info":
      return [{ to: "in_review", text: "Tiếp tục kiểm tra" }, REJECT];
    case "confirmed":
      return [{ to: "items_received", text: "Đã nhận hàng gửi về" }, REJECT];
    case "items_received":
      return [RESOLVE, REJECT];
    case "resolved":
    case "rejected":
    case "cancelled":
      return [];
  }
}

/** Trạng thái phải nhập thêm trước khi gửi; còn lại bấm là đổi. */
export const hasForm = (to: OrderRequestStatus) =>
  to === "needs_info" || to === "confirmed" || to === "resolved" || to === "rejected";

export const MSG_MIN = 5;
export const MSG_MAX = 1000;
export const ADDRESS_MIN = 10;
export const ADDRESS_MAX = 300;
export const CODE_MIN = 3;
export const CODE_MAX = 40;
export const TRACKING_MAX = 60;
export const REASON_MAX = 500;

/** Số ký tự như máy chủ đếm: theo điểm mã, không theo UTF-16. */
export const runeCount = (s: string) => Array.from(s).length;

/** Lỗi của một ô chữ (đã cắt khoảng trắng); undefined: hợp lệ. */
export function textError(text: string, min: number, max: number): string | undefined {
  const n = runeCount(text.trim());
  return n < min || n > max ? `Cần ${String(min)} đến ${max.toLocaleString("vi-VN")} ký tự` : undefined;
}

export interface StatusForm {
  message: string;
  address: string;
  packageCode: string;
  /** "2026-12-30". */
  deadline: string;
  tracking: string;
  reason: string;
}
export const EMPTY_FORM: StatusForm = {
  message: "",
  address: "",
  packageCode: "",
  deadline: "",
  tracking: "",
  reason: "",
};

export function shipBackErrors(f: StatusForm, today: string): Partial<Record<keyof StatusForm, string>> {
  const address = textError(f.address, ADDRESS_MIN, ADDRESS_MAX);
  const packageCode = textError(f.packageCode, CODE_MIN, CODE_MAX);
  const deadline = f.deadline === "" ? "Chọn hạn gửi" : f.deadline < today ? "Hạn gửi từ hôm nay trở đi" : undefined;
  return {
    ...(address === undefined ? {} : { address }),
    ...(packageCode === undefined ? {} : { packageCode }),
    ...(deadline === undefined ? {} : { deadline }),
  };
}

/** Đủ và đúng những ô mà trạng thái `to` cần. */
export function formReady(to: OrderRequestStatus, f: StatusForm, today: string): boolean {
  switch (to) {
    case "needs_info":
      return textError(f.message, MSG_MIN, MSG_MAX) === undefined;
    case "confirmed":
      return Object.keys(shipBackErrors(f, today)).length === 0;
    case "resolved":
      return textError(f.tracking, 0, TRACKING_MAX) === undefined;
    case "rejected":
      return textError(f.reason, 1, REASON_MAX) === undefined;
    default:
      return true;
  }
}

/** Thân đổi trạng thái: chỉ mang ô của đúng trạng thái đó, chữ gõ dở ở nút khác không đi theo. */
export function statusBody(to: OrderRequestStatus, version: number, f: StatusForm): SetOrderRequestStatusRequest {
  const base = { status: to, version };
  switch (to) {
    case "needs_info":
      return { ...base, message: f.message.trim() };
    case "confirmed":
      return {
        ...base,
        shipBack: { address: f.address.trim(), packageCode: f.packageCode.trim(), deadline: f.deadline },
      };
    case "resolved":
      return f.tracking.trim() === "" ? base : { ...base, outcome: { trackingCode: f.tracking.trim() } };
    case "rejected":
      return { ...base, outcome: { reason: f.reason.trim() } };
    default:
      return base;
  }
}

/** Tin khách đọc được trên website. */
export const replyBody = (text: string): ReplyOrderRequestRequest => ({ body: text.trim(), visibleToCustomer: true });
/** Ghi chú nội bộ: khách không thấy. */
export const noteBody = (text: string): ReplyOrderRequestRequest => ({ body: text.trim(), visibleToCustomer: false });
