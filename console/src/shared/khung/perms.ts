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
  refundRecord: "cash.refunds.record",
  shipmentRead: "fulfillment.read",
  shipmentShip: "fulfillment.ship",
  shipmentQuote: "fulfillment.quote",
  shipmentCancel: "fulfillment.cancel",
  shipmentPrint: "fulfillment.print",
  shipmentPack: "fulfillment.pack",
  customerRead: "customer.read",
  customerDetail: "customer.detail",
  customerCreate: "customer.create",
  customerUpdate: "customer.write",
  customerDelete: "customer.delete",
  customerMerge: "customer.merge",
  staffManage: "identity.users.manage",
  roleManage: "identity.roles.manage",
  viewLimitManage: "identity.view_limits.manage",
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

/** Tài khoản chủ, đọc từ getMe (PQ-8 thêm trường isOwner). Máy chủ chưa trả trường này → undefined: chưa biết. */
export function isOwner(me: Me): boolean | undefined {
  return "isOwner" in me ? me.isOwner === true : undefined;
}

/** Nhóm quyền của người đang dùng (PQ-8 thêm getMe.roleKey); chưa có trường này → undefined. */
export function myRoleKey(me: Me): string | undefined {
  return "roleKey" in me && typeof me.roleKey === "string" ? me.roleKey : undefined;
}

/** Quyền của người xem (đọc từ /api/v1/me); máy chủ vẫn là nơi chặn. */
export function usePerms() {
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const grants = me.data?.grants ?? [];
  return {
    // Theo data, không theo isSuccess: đọc lại lỗi (429, rớt mạng) vẫn giữ màn đang mở và chữ đang gõ.
    loaded: me.data !== undefined,
    userId: me.data?.userId ?? "",
    roleKey: me.data === undefined ? undefined : myRoleKey(me.data),
    // PQ-8 chưa lên máy chủ (getMe chưa có isOwner) thì chưa tạo tài khoản, đặt lại mật khẩu được.
    passwordAccounts: me.data !== undefined && isOwner(me.data) !== undefined,
    can: (p: string) => hasPermission(grants, p),
  };
}
