// Việc làm được với một phiếu: cùng một luật cho menu dòng và hộp chi tiết.
import type { StockMove } from "../../api";

export type MoveAction = "view" | "edit" | "delete" | "openOrder";

export interface MoveRights {
  /** Đọc một phiếu (getStockMove): xem, và trước khi sửa, xóa. */
  detail: boolean;
  /** Sửa phiếu đã ghi sổ của nhà cung cấp, phiếu khác: cả hai đi qua ghi sổ. */
  editSupplier: boolean;
  editOther: boolean;
  remove: boolean;
}

export function moveRights(can: (p: string) => boolean): MoveRights {
  const detail = can("inventory.documents.detail");
  const post = detail && can("inventory.documents.post");
  return {
    detail,
    editSupplier: post && can("inventory.supplier_documents.update"),
    editOther: post && can("inventory.documents.update"),
    remove: detail && can("inventory.documents.delete"),
  };
}

/** Sửa, Xóa chỉ cho phiếu nhập, xuất lập tay; phiếu do đơn hay kiểm kho sinh ra thì không. */
export function moveActions(m: StockMove, can: MoveRights): MoveAction[] {
  const manual = m.source === "supplier" || m.source === "other";
  const changeable = manual && m.editable && m.documentId !== undefined;
  const edit = m.source === "supplier" ? can.editSupplier : can.editOther;
  return [
    ...(can.detail ? (["view"] as const) : []),
    ...(changeable && edit ? (["edit"] as const) : []),
    ...(changeable && can.remove ? (["delete"] as const) : []),
    ...(m.orderId === undefined ? [] : (["openOrder"] as const)),
  ];
}
