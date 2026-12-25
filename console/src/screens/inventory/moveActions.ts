// Việc làm được với một phiếu: cùng một luật cho menu dòng và hộp chi tiết.
import type { StockMove } from "../../api";

export type MoveAction = "view" | "edit" | "delete" | "openOrder";

/** Sửa, Xóa chỉ cho phiếu nhập, xuất lập tay; phiếu do đơn hay kiểm kho sinh ra thì không. */
export function moveActions(m: StockMove, can: { post: boolean }): MoveAction[] {
  const manual = m.source === "supplier" || m.source === "other";
  const change: MoveAction[] = can.post && manual && m.editable && m.documentId !== undefined ? ["edit", "delete"] : [];
  return ["view", ...change, ...(m.orderId === undefined ? [] : (["openOrder"] as const))];
}
