// KIỂU TẠM của Màn 10 (plan docs/plan/ctv.md việc 11): các API, trường mà CTV-7, CTV-8, CTV-9 thêm nhưng mã sinh trên
// nhánh này chưa có. Cả màn CTV chỉ lấy từ tệp này; ba nhánh đó gộp vào main thì đổi sang src/api rồi xóa tệp.
import { client } from "../../api/client.gen";
import type { AffiliateSettings, Attribution, LedgerEntry, Payout, StaffPayoutProfile } from "../../api";

// CTV-7
export type Settings = AffiliateSettings & { buyerHoldAmount?: number; buyerHoldDays?: number };

// CTV-9
export type LedgerRow = LedgerEntry & { reasonCode?: string };
export type PayoutProfile = StaffPayoutProfile & {
  sharedBank?: readonly { affiliateId: string; affiliateCode?: string }[];
};

// CTV-8
export type PayoutRow = Payout & {
  orderCount?: number;
  recipientCount?: number;
  staffAssignedCount?: number;
  releasedCount?: number;
};

export interface ChangeRequest {
  id: string;
  kind: "attribution" | "adjustment";
  status: "open" | "approved" | "rejected" | "cancelled";
  affiliateId: string;
  affiliateCode?: string;
  affiliateName: string;
  orderId?: string;
  orderCode?: string;
  currentAffiliateId?: string;
  currentAffiliateCode?: string;
  currentAffiliateName?: string;
  /** Chỉ có ở cộng số dư. */
  amount?: number;
  reason: string;
  requestedBy: string;
  requestedByName: string;
  requestedAt: string;
  decidedBy?: string;
  decidedByName?: string;
  decidedAt?: string;
  decisionNote?: string;
  /** Người đang xem duyệt được không. */
  canDecide: boolean;
  /** Người mua đã tới mốc giữ đơn. */
  overThreshold?: boolean;
  /** Chỉ có ở gắn CTV đang mở: tổng người mua đã mua qua CTV đó. */
  buyerTotal?: number;
  version: number;
}
export interface ChangeRequestList {
  items: ChangeRequest[];
  total: number;
}
export interface NewChangeRequest {
  kind: ChangeRequest["kind"];
  affiliateId: string;
  orderId?: string;
  attributionVersion?: number;
  amount?: number;
  reason: string;
}
export interface Decision {
  decision: "approve" | "reject";
  note?: string;
  /** Duyệt gắn CTV: số đang hiện cho người duyệt; máy chủ tính ra lớn hơn thì trả version_conflict. */
  buyerTotal?: number;
  version: number;
}

export interface BuyerOrder {
  orderId: string;
  orderCode: string;
  createdAt: string;
  amount: number;
  samePhone: boolean;
  sameAddress: boolean;
  reviewStatus: Attribution["reviewStatus"];
  isCurrent: boolean;
}
export interface Buyer {
  total: number;
  holdAmount: number;
  holdDays: number;
  /** Tối đa 50 đơn mới nhất; orderCount là số đơn thật. */
  orders: BuyerOrder[];
  orderCount: number;
}

const BASE = "/api/v1/affiliate-change-requests";
const write = (key: string) => ({ "Content-Type": "application/json", "Idempotency-Key": key });

export const listChangeRequests = (query: {
  status?: ChangeRequest["status"];
  affiliateId?: string;
  orderId?: string;
  limit?: number;
}) => client.get<{ 200: ChangeRequestList }>({ url: BASE, query });

export const createChangeRequest = (key: string, body: NewChangeRequest) =>
  client.post<{ 201: ChangeRequest }>({ url: BASE, body, headers: write(key) });

export const decideChangeRequest = (key: string, id: string, body: Decision) =>
  client.post<{ 200: ChangeRequest }>({ url: `${BASE}/{id}/decide`, path: { id }, body, headers: write(key) });

export const cancelChangeRequest = (key: string, id: string, version: number) =>
  client.post<{ 200: ChangeRequest }>({
    url: `${BASE}/{id}/cancel`,
    path: { id },
    body: { version },
    headers: write(key),
  });

export const getAttributionBuyer = (id: string) =>
  client.get<{ 200: Buyer }>({ url: "/api/v1/affiliate-attributions/buyer/{id}", path: { id } });
