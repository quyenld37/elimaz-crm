// Chỗ màn CTV cần mà máy chủ chưa có (docs/plan/ky-thuat/ctv-may-chu.md). Có rồi thì sinh lại client và xóa phần đó.
import type {
  AffiliateList,
  AffiliateStatus,
  AffiliateTier,
  Attribution,
  CommissionList,
  CommissionStatus,
} from "../../api";
import { client } from "../../api/client.gen";
import { ApiError, unwrap } from "../../app/errors";

/** CTV-4 */
export interface AffiliateListQuery {
  status?: AffiliateStatus;
  tier?: AffiliateTier;
  q?: string;
  erased?: boolean;
  cursor?: string;
  limit?: number;
}
/** CTV-4 */
export interface AffiliateListTotal {
  total: number;
}
/** CTV-4 */
export interface CommissionListQuery {
  q?: string;
  status?: CommissionStatus;
  affiliateId?: string;
  missingRule?: boolean;
  cursor?: string;
  limit?: number;
}

export const listCommissions = (query: CommissionListQuery) =>
  unwrap(
    client.get<{ 200: CommissionList & AffiliateListTotal }>({
      url: "/api/v1/affiliate-commissions",
      query: { ...query },
    }),
  );

/** CTV-5 (nhánh máy chủ chưa gộp): ai xử lý ghi nhận, lúc nào, lý do nguyên văn. */
export interface AttributionReview {
  reviewNote?: string;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: string;
}
export type ReviewedAttribution = Attribution & AttributionReview;

export const listCtv = (query: AffiliateListQuery) =>
  unwrap(client.get<{ 200: AffiliateList & AffiliateListTotal }>({ url: "/api/v1/affiliates", query: { ...query } }));

/**
 * Plan máy chủ chưa ghi (đề nghị thêm vào CTV-4): thân lỗi 409 `affiliate_phone_taken` có thêm `affiliateId` của hồ sơ
 * đang giữ SĐT, để form đưa link mở hồ sơ đó. Thiếu trường này thì form chỉ báo lỗi, không có link.
 */
export function phoneOwnerOf(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.code !== "affiliate_phone_taken") return null;
  const id = e.details.affiliateId;
  return typeof id === "string" ? id : null;
}
