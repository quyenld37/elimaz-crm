// Đọc chung của các màn Kho (Task 729): quyền của người xem (usePerms của màn Đơn, có canAt theo kho) và danh sách kho
// người xem được đọc (máy chủ lọc theo phạm vi; API vẫn kiểm từng yêu cầu).
import { useQuery } from "@tanstack/react-query";
import { listWarehouses } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { usePerms } from "../don/orderData";
import { canAt } from "./stocktakeRules";

/** Quyền của người xem; canAt kiểm theo phạm vi kho (toàn shop hoặc đúng kho đó). */
export function useInventoryPerms() {
  const perms = usePerms();
  return { ...perms, canAt: (p: string, warehouseId: string) => canAt(perms.grants, p, warehouseId) };
}

export function useWarehouses() {
  return useQuery({ queryKey: queryKey("inventory.warehouses"), queryFn: () => unwrap(listWarehouses()) });
}
