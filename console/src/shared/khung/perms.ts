// Quyền của người đang dùng, cho mọi màn.
import { useQuery } from "@tanstack/react-query";
import { getMe, type Me } from "../../api";
import { unwrap } from "../../app/errors";
import { hasPermission } from "../../app/nav";
import { queryKey } from "../../app/queryClient";

/**
 * Tên khóa quyền màn hình đang kiểm (bảng nút: docs/plan/phan-quyen-nut-don-hang.md). Khóa mới được máy chủ tách ở
 * PQ-1..PQ-6; getMe trả chuỗi nên không cần sinh lại client.
 */
export const PERM = {
  orderRead: "order.read",
  orderCreate: "order.create",
  orderCopy: "order.copy",
  orderUpdate: "order.update",
  orderNote: "order.note",
  orderDiscount: "order.discount",
  orderPrice: "order.price",
  orderConfirm: "order.confirm",
  orderCancel: "order.cancel",
  orderDelete: "order.delete",
  orderDeletedRead: "order.deleted.read",
  returnRead: "order.return.read",
  returnCreate: "order.return",
  returnReceive: "order.return.receive",
  /** Bán tại quầy: bán, xem hóa đơn · trả hàng · mở ca, chi phí, kết ca, lịch sử, Báo cáo kết ca. */
  posSell: "pos.sell",
  posReturn: "pos.return",
  posShift: "pos.shift",
  refundRead: "cash.cod.read",
  refundRecord: "cash.refunds.record",
  paymentRecord: "cash.payments.record",
  refundWaive: "cash.refunds.waive",
  shipmentRead: "fulfillment.read",
  shipmentShip: "fulfillment.ship",
  shipmentQuote: "fulfillment.quote",
  shipmentCancel: "fulfillment.cancel",
  shipmentPrint: "fulfillment.print",
  shipmentPack: "fulfillment.pack",
  shipmentIncident: "fulfillment.incidents.work",
  callbackWork: "fulfillment.callbacks.work",
  carrierRead: "fulfillment.carrier_accounts.read",
  customerRead: "customer.read",
  customerDetail: "customer.detail",
  customerCreate: "customer.create",
  customerUpdate: "customer.write",
  customerDelete: "customer.delete",
  customerMerge: "customer.merge",
  staffManage: "identity.users.manage",
  roleManage: "identity.roles.manage",
  viewLimitManage: "identity.view_limits.manage",
  /** Máy chủ và docs/quyen.md chưa có (PR TT-3); tới lúc đó màn dùng quyền tạm ở screens/payments/pendingApi.ts. */
  paymentSettings: "payment.settings.manage",
} as const;

/** Quyền một mục cần; nhiều khóa là cần đủ. */
export type Need = string | readonly string[];

/** Đủ mọi quyền của `need`; không khai need (mục khóa, mục ai xem được màn cũng làm được) thì luôn đủ. */
export function allowed(need: Need | undefined, can: (p: string) => boolean): boolean {
  if (need === undefined) return true;
  return typeof need === "string" ? can(need) : need.every(can);
}

/** Bỏ mục thiếu quyền, giữ mục khóa (chức năng chưa làm). Rỗng thì màn không vẽ nút thả. */
export function visibleItems<T extends { need?: Need | undefined }>(
  items: readonly T[],
  can: (p: string) => boolean,
): T[] {
  return items.filter((i) => allowed(i.need, can));
}

/** Tài khoản chủ, đọc từ getMe.isOwner. Câu trả lời không có trường này → undefined: chưa biết. */
export function isOwner(me: Me): boolean | undefined {
  return "isOwner" in me ? me.isOwner === true : undefined;
}

/** Quyền của người xem (đọc từ /api/v1/me); máy chủ vẫn là nơi chặn. */
export function usePerms() {
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const grants = me.data?.grants ?? [];
  return {
    // Theo data, không theo isSuccess: đọc lại lỗi (429, rớt mạng) vẫn giữ màn đang mở và chữ đang gõ.
    loaded: me.data !== undefined,
    userId: me.data?.userId ?? "",
    /** Chủ shop. Chưa biết thì coi như không phải. */
    owner: me.data !== undefined && isOwner(me.data) === true,
    /** Nhóm quyền của người đang dùng; chưa xếp nhóm → undefined. */
    roleKey: me.data?.roleKey ?? undefined,
    // Chế độ đăng nhập access (getMe không có authMode): tài khoản tên đăng nhập, mật khẩu chưa vào được, nên chưa
    // tạo hay đặt lại mật khẩu.
    passwordAccounts: me.data?.authMode === "password",
    can: (p: string) => hasPermission(grants, p),
  };
}
