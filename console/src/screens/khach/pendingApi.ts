// Chỗ màn Khách hàng cần mà API chưa có (plan docs/plan/khach-hang.md, việc 7). Trường máy chủ chưa trả đều là tùy chọn,
// thiếu thì màn để trống. Làm việc 7 xong: dùng client sinh rồi xóa tệp này.
import type { CustomerAddress, CustomerListItem, CustomerStats } from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

export type CustomerStatsX = CustomerStats & {
  firstPurchaseAt?: string;
  lastPurchaseAt?: string;
  cycleDays?: number;
  idleDays?: number;
};
export type CustomerRow = Omit<CustomerListItem, "stats"> & {
  stats: CustomerStatsX;
  birthday?: string;
  defaultAddress?: CustomerAddress;
};
export interface CustomerQuery {
  q?: string;
  code?: string;
  purchasesFrom?: number;
  purchasesTo?: number;
  cycleFrom?: number;
  cycleTo?: number;
  idleFrom?: number;
  idleTo?: number;
  sort?: "created" | "last_purchase" | "total_spent";
  cursor?: string;
  limit: number;
}
export interface CustomerRows {
  items: CustomerRow[];
  total?: number;
  nextCursor?: string;
}
export interface CustomerTabCounts {
  total: number;
  tabs?: { buyMany: number; buyOften: number; buyLapsed: number };
}

export const listCustomerRows = (q: CustomerQuery) =>
  unwrap(client.get<{ 200: CustomerRows }>({ url: "/api/v1/customers", query: { ...q } }));

export const countCustomerTabs = () =>
  unwrap(client.get<{ 200: CustomerTabCounts }>({ url: "/api/v1/customers/counts" }));
