// Menu trạng thái của một đơn, như menu ở nút trạng thái của Nhanh (plan việc 2): mỗi trạng thái làm được gì, mục nào
// hiện mà khóa. Dùng chung cho danh sách và menu Thao tác của chi tiết. Máy chủ vẫn kiểm lại từng thao tác.
import type { CancelReason, OrderCancelKind, OrderLabel } from "../../api";

export type ActKey =
  | "view"
  | "confirm"
  | "approve"
  | "wait"
  | "unwait"
  | "ship"
  | "edit"
  | "cancel"
  | "carrierCancel"
  | "askReturn"
  | "receive"
  | "makeReturn"
  | "check"
  | "reopen"
  | "reopenShip";

/** Đơn nhìn từ menu: cả dòng danh sách lẫn đơn đầy đủ đều đọc ra được. */
export interface MenuOrder {
  label: OrderLabel;
  cancelKind: OrderCancelKind;
  /** Đơn từng có vận đơn. */
  shipped: boolean;
}

export interface MenuItem {
  text: string;
  /** Không có: mục khóa. */
  act?: ActKey;
  /** Vì sao chưa bấm được; mục "làm sau" thì không có câu, chỉ có ổ khóa. */
  why?: string;
  danger?: boolean;
}

const PERM: Readonly<Record<ActKey, { key: string; name: string } | null>> = {
  view: null,
  confirm: { key: "order.confirm", name: "xác nhận đơn" },
  approve: { key: "order.discount.approve", name: "duyệt giảm giá" },
  wait: { key: "order.confirm", name: "xác nhận đơn" },
  unwait: { key: "order.confirm", name: "xác nhận đơn" },
  ship: { key: "fulfillment.ship", name: "gửi hãng" },
  edit: { key: "order.update", name: "sửa đơn" },
  cancel: { key: "order.cancel", name: "hủy đơn" },
  carrierCancel: { key: "order.cancel", name: "hủy đơn" },
  askReturn: { key: "fulfillment.cancel", name: "hủy vận đơn" },
  receive: { key: "order.return.receive", name: "nhận hàng hoàn" },
  makeReturn: { key: "order.return", name: "trả hàng" },
  check: { key: "fulfillment.read", name: "xem vận đơn" },
  reopen: { key: "order.confirm", name: "xác nhận đơn" },
  reopenShip: { key: "fulfillment.ship", name: "gửi hãng" },
};

const TEXT: Readonly<Record<ActKey, string>> = {
  view: "Xem chi tiết",
  confirm: "Xác nhận đơn hàng",
  approve: "Duyệt giảm giá",
  wait: "Chờ khách xác nhận",
  unwait: "Bỏ chờ khách",
  ship: "Gửi sang hãng vận chuyển",
  edit: "Sửa",
  cancel: "Hủy đơn",
  carrierCancel: "Báo hãng vận chuyển hủy đơn",
  askReturn: "Báo hãng hoàn hàng",
  receive: "Nhận hàng hoàn",
  makeReturn: "Tạo phiếu trả hàng",
  check: "Kiểm tra với hãng",
  reopen: "Xác nhận đơn hàng",
  reopenShip: "Gửi sang hãng vận chuyển",
};

const RETURN_LOCK: MenuItem = { text: TEXT.makeReturn, why: "Chỉ tạo khi khách đã nhận hàng" };
const DELETE_LOCK: MenuItem = { text: "Xóa" };

/** Mục khóa ở mọi trạng thái, cuối menu. */
export const LATER: readonly MenuItem[] = [
  "Copy đơn hàng",
  "Tạo link thanh toán",
  "Hóa đơn bán lẻ",
  "Hóa đơn bán sỉ",
  "Hóa đơn điện tử nháp",
  "Phát hành hóa đơn điện tử",
].map((text) => ({ text }));

type Entry = ActKey | MenuItem;

function entries(o: MenuOrder): readonly Entry[] {
  switch (o.label) {
    case "draft":
    case "new":
    case "awaiting_customer":
    case "out_of_stock":
      return [
        "confirm",
        // Như Nhanh: gửi thẳng được, lúc gửi đơn tự xác nhận trước.
        "ship",
        o.label === "awaiting_customer" ? "unwait" : "wait",
        "edit",
        "cancel",
        DELETE_LOCK,
        RETURN_LOCK,
      ];
    case "awaiting_discount_approval":
      return ["approve", { text: TEXT.confirm, why: "Phải duyệt giảm giá trước" }, "edit", "cancel", DELETE_LOCK];
    case "confirmed":
    case "packing":
    case "packed":
      return ["ship", "edit", "cancel", DELETE_LOCK, RETURN_LOCK];
    case "awaiting_pickup":
    case "shipping":
      return ["carrierCancel", RETURN_LOCK];
    case "delivery_failed":
      return ["view", "askReturn", { text: "Khiếu nại" }, RETURN_LOCK];
    case "returning":
      return ["receive", { text: "Khiếu nại" }, RETURN_LOCK];
    case "delivered":
      return ["makeReturn", { text: "Đã đối soát đơn hàng" }];
    case "sending":
    case "cancel_requested":
      return ["check", "view", ...["Sửa", "Hủy đơn", "Xóa"].map((text) => ({ text, why: "Đang chờ hãng trả lời" }))];
    case "returned":
      return ["view", RETURN_LOCK];
    case "cancelled":
      if (o.shipped || o.cancelKind === "carrier") return ["view", RETURN_LOCK];
      return [
        ...(o.cancelKind === "system" ? [] : ["reopen" as const]),
        "reopenShip",
        "edit",
        DELETE_LOCK,
        RETURN_LOCK,
      ];
  }
}

export function orderMenu(o: MenuOrder, can: (perm: string) => boolean): MenuItem[] {
  return entries(o).map((e) => {
    if (typeof e !== "string") return e;
    const p = PERM[e];
    if (p !== null && !can(p.key)) return { text: TEXT[e], why: `Cần quyền ${p.name}` };
    return { text: TEXT[e], act: e, ...(e === "cancel" || e === "carrierCancel" ? { danger: true } : {}) };
  });
}

/** Loại hủy: danh sách có sẵn của máy chủ, đơn đầy đủ thì suy như máy chủ (orderview.CancelKindOf). */
export function cancelKindOf(o: {
  cancelKind?: OrderCancelKind | undefined;
  cancelReason?: CancelReason | undefined;
  cancelledViaCarrier?: boolean | undefined;
}): OrderCancelKind {
  if (o.cancelKind !== undefined) return o.cancelKind;
  if (o.cancelledViaCarrier === true) return "carrier";
  if (o.cancelReason === "out_of_stock") return "out_of_stock";
  if (o.cancelReason === "draft_expired" || o.cancelReason === "duplicate") return "system";
  return "customer";
}
