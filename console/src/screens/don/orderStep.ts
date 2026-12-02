// Bước kế tiếp của đơn đang mở (nháp, mới), dùng chung cho trang chi tiết và khung xem nhanh của danh sách (D4):
// duyệt giảm giá (có quyền duyệt), hoặc xác nhận; không làm được thì nói lý do (hiện mờ trong menu "Thêm").
import type { Order } from "../../api";

export type NextStep = { kind: "approve" | "confirm"; text: string } | { kind: "blocked"; text: string; why: string };

export function nextStep(
  o: Pick<Order, "status" | "pendingReason" | "addressComplete">,
  can: (perm: string) => boolean,
): NextStep | null {
  const open = o.status === "draft" || o.status === "new";
  if (!open) return null;
  const waitsApproval = o.pendingReason === "discount_approval";
  if (waitsApproval && can("order.discount.approve")) {
    return { kind: "approve", text: o.status === "new" ? "Duyệt giảm giá và xác nhận" : "Duyệt giảm giá" };
  }
  if (!can("order.confirm")) return null;
  if (waitsApproval) return { kind: "blocked", text: "Xác nhận", why: "Cần duyệt giảm giá trước" };
  if (o.status === "draft" && o.addressComplete !== true) {
    return { kind: "blocked", text: "Xác nhận", why: "Cần đủ địa chỉ giao (tỉnh, xã/phường) trước" };
  }
  return { kind: "confirm", text: "Xác nhận" };
}
