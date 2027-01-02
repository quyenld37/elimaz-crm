// Menu trạng thái của một đơn, như menu ở nút trạng thái của Nhanh (plan việc 2): mỗi trạng thái làm được gì, mục nào
// hiện mà khóa. Dùng chung cho danh sách và menu Thao tác của chi tiết. Máy chủ vẫn kiểm lại từng thao tác.
import type { CancelReason, OrderCancelKind, OrderLabel, OrderListItem } from "../../api";
import { PERM, visibleItems, type Need } from "../../shared/khung/perms";
import { returnLinkOf } from "./returnRules";

export type ActKey =
  | "view"
  | "confirm"
  | "wait"
  | "unwait"
  | "ship"
  | "edit"
  /** Sửa đơn mà hãng chắc chưa nhận: gỡ vận đơn hỏng khỏi đơn rồi mới mở form. */
  | "editUnsent"
  | "cancel"
  | "carrierCancel"
  | "askReturn"
  | "receive"
  | "makeReturn"
  | "check"
  | "reopen"
  | "reopenShip"
  | "delete"
  | "copy"
  | "payLink";

/** Tạo link thanh toán: bấm được, hay hiện mà khóa kèm lý do. */
export type PayLinkAccess = { ok: true } | { ok: false; why: string };

/** Đơn nhìn từ menu: cả dòng danh sách lẫn đơn đầy đủ đều đọc ra được. */
export interface MenuOrder {
  label: OrderLabel;
  cancelKind: OrderCancelKind;
  /** Đơn đang còn mã vận đơn. */
  tracking: boolean;
  /** Đang gửi hãng mà hãng chắc chưa nhận (create_state not_sent). */
  notSent?: boolean;
  /** Đơn khách trả lại hàng: chỉ xem. */
  isReturn?: boolean;
  /** Vì sao chưa đổi trạng thái, gửi hãng được (đang chờ khách chuyển khoản). */
  hold?: string | undefined;
  /** Không có: đơn không tạo được link thanh toán, menu không có mục này. */
  payLink?: PayLinkAccess | undefined;
}

export interface MenuItem {
  text: string;
  /** Không có: mục khóa. */
  act?: ActKey;
  /** Vì sao chưa bấm được; mục "làm sau" thì không có câu, chỉ có ổ khóa. */
  why?: string;
  danger?: boolean;
  /** Quyền của việc này; mục khóa không có. */
  need?: Need;
}

/** Quyền của từng việc; thiếu quyền thì mục biến mất khỏi menu (chủ shop 24/12), ổ khóa chỉ cho việc chưa làm. */
const NEED: Readonly<Record<ActKey, Need | undefined>> = {
  view: undefined,
  confirm: PERM.orderConfirm,
  wait: PERM.orderCancel,
  unwait: PERM.orderCancel,
  ship: PERM.shipmentShip,
  edit: PERM.orderUpdate,
  editUnsent: [PERM.orderUpdate, PERM.shipmentCancel],
  cancel: PERM.orderCancel,
  carrierCancel: [PERM.orderCancel, PERM.shipmentCancel],
  askReturn: PERM.shipmentCancel,
  receive: PERM.returnReceive,
  makeReturn: PERM.returnCreate,
  check: PERM.shipmentRead,
  reopen: PERM.orderConfirm,
  reopenShip: [PERM.shipmentShip, PERM.orderConfirm],
  delete: PERM.orderDelete,
  copy: [PERM.orderCopy, PERM.orderCreate],
  payLink: PERM.orderUpdate,
};

/** Đơn chưa xác nhận: gửi hãng thì xác nhận trước, nên cần cả quyền xác nhận. */
export const UNCONFIRMED: readonly OrderLabel[] = [
  "draft",
  "new",
  "awaiting_payment",
  "awaiting_discount_approval",
  "awaiting_customer",
  "out_of_stock",
];

export const TEXT_PAY_LINK = "Tạo link thanh toán";
const TEXT: Readonly<Record<ActKey, string>> = {
  view: "Xem chi tiết",
  confirm: "Xác nhận đơn hàng",
  wait: "Chờ xác nhận",
  unwait: "Bỏ chờ khách",
  ship: "Gửi sang hãng vận chuyển",
  edit: "Sửa",
  editUnsent: "Sửa",
  cancel: "Hủy đơn",
  carrierCancel: "Báo hãng vận chuyển hủy đơn",
  askReturn: "Báo hãng hoàn hàng",
  receive: "Nhận hàng hoàn",
  makeReturn: "Tạo phiếu trả hàng",
  check: "Kiểm tra với hãng",
  reopen: "Xác nhận đơn hàng",
  reopenShip: "Gửi sang hãng vận chuyển",
  delete: "Xóa",
  copy: "Copy đơn hàng",
  payLink: TEXT_PAY_LINK,
};

const DANGER: readonly ActKey[] = ["cancel", "carrierCancel", "delete"];

/** Mục khóa ở mọi trạng thái, cuối menu. */
export const LATER: readonly MenuItem[] = [
  "Hóa đơn bán lẻ",
  "Hóa đơn bán sỉ",
  "Hóa đơn điện tử nháp",
  "Phát hành hóa đơn điện tử",
].map((text) => ({ text }));

/** Việc khóa lại khi đơn đang chờ khách chuyển khoản. */
const HELD: readonly ActKey[] = ["confirm", "ship", "wait", "unwait", "payLink"];

type Entry = ActKey | MenuItem;

/** Phiếu trả hàng và Copy đơn có ở mọi trạng thái (Nhanh, plan việc 2, 7d). */
function entries(o: MenuOrder): readonly Entry[] {
  if (o.isReturn === true) return ["view"];
  switch (o.label) {
    case "draft":
    case "new":
    case "awaiting_payment":
    case "awaiting_discount_approval":
    case "awaiting_customer":
    case "out_of_stock":
      return [
        "confirm",
        // Như Nhanh: gửi thẳng được, lúc gửi đơn tự xác nhận trước.
        "ship",
        o.label === "awaiting_customer" ? "unwait" : "wait",
        "edit",
        "cancel",
        "delete",
        "makeReturn",
        "copy",
      ];
    case "confirmed":
    case "packing":
    case "packed":
      return ["ship", "edit", "cancel", "delete", "makeReturn", "copy"];
    case "awaiting_pickup":
    case "shipping":
      return ["carrierCancel", "makeReturn", "copy"];
    case "delivery_failed":
      return ["view", "askReturn", "makeReturn", "copy"];
    case "returning":
      return ["receive", "makeReturn", "copy"];
    case "delivered":
      return ["makeReturn", "copy", { text: "Đã đối soát đơn hàng" }];
    case "sending":
    case "cancel_requested":
      if (o.label === "sending" && o.notSent === true)
        return [
          "check",
          "view",
          "copy",
          "editUnsent",
          // Đơn còn vận đơn nên máy chủ đòi cả quyền hủy vận đơn.
          { text: TEXT.cancel, act: "cancel", danger: true, need: NEED.carrierCancel },
          { text: TEXT.delete, why: "Hủy đơn trước rồi mới xóa được", need: NEED.delete },
        ];
      return [
        "check",
        "view",
        "copy",
        ...(["edit", "cancel", "delete"] as const).map((a) => ({
          text: TEXT[a],
          why: "Đang chờ hãng trả lời",
          need: NEED[a],
        })),
      ];
    case "returned":
      return ["view", "makeReturn", "copy"];
    case "cancelled":
      // Còn mã vận đơn: hàng có thể đang ở hãng, không xóa, không sửa, không xác nhận lại.
      if (o.tracking) return ["carrierCancel", "view", "makeReturn", "copy"];
      return [
        ...(o.cancelKind === "customer" || o.cancelKind === "out_of_stock" ? ["reopen" as const] : []),
        "reopenShip",
        "edit",
        "delete",
        "makeReturn",
        "copy",
      ];
  }
}

export function orderMenu(o: MenuOrder, can: (perm: string) => boolean): MenuItem[] {
  const { payLink } = o;
  const link: readonly Entry[] =
    payLink === undefined
      ? []
      : payLink.ok || o.hold !== undefined
        ? ["payLink"]
        : [{ text: TEXT.payLink, why: payLink.why, need: PERM.orderUpdate }];
  const all = [...entries(o), ...link].map((e): MenuItem => {
    if (typeof e !== "string") return e;
    const need = e === "ship" && UNCONFIRMED.includes(o.label) ? [PERM.shipmentShip, PERM.orderConfirm] : NEED[e];
    const byNeed = need === undefined ? {} : { need };
    if (o.hold !== undefined && HELD.includes(e)) return { text: TEXT[e], why: o.hold, ...byNeed };
    return {
      text: TEXT[e],
      act: e,
      ...byNeed,
      ...(DANGER.includes(e) ? { danger: true } : {}),
    };
  });
  return visibleItems(all, can);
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
  if (["draft_expired", "duplicate", "payment_timeout"].includes(o.cancelReason ?? "")) return "system";
  return "customer";
}

/** Dòng của danh sách đơn, đọc cho menu. */
export const menuOrder = (o: OrderListItem, hold?: string): MenuOrder => ({
  label: o.label,
  cancelKind: cancelKindOf(o),
  tracking: (o.shipment?.trackingCode ?? "") !== "",
  isReturn: returnLinkOf(o).isReturn,
  hold,
});
