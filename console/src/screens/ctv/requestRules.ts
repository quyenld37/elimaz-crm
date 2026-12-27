// Chữ và luật của đề nghị cần người thứ hai duyệt, của các đơn cùng người nhận (plan docs/plan/ctv.md việc 11).
import type { AffiliateChangeRequest, AffiliateStatus, AttributionBuyerOrder, Payout } from "../../api";
import { ApiError, errorMessage } from "../../app/errors";
import { formatDateTime, formatMoney, isConflict } from "../../shared/khung";

/** Lý do của đề nghị, của lần từ chối: 10 đến 500 ký tự sau khi bỏ khoảng trắng hai đầu. */
export function longReasonError(reason: string): string | undefined {
  const n = Array.from(reason.trim()).length;
  return n < 10 || n > 500 ? "Ghi lý do từ 10 đến 500 chữ" : undefined;
}

export const TEXT_SELF_REQUEST = "Người đề nghị không tự duyệt được";
export const TEXT_SELF_PROFILE = "Người nhập không tự duyệt được. Nhờ người khác có quyền duyệt.";

export function requestTitle(r: AffiliateChangeRequest): string {
  if (r.kind === "adjustment") return "Cộng số dư";
  return r.currentAffiliateId === undefined ? "Gắn CTV cho đơn" : "Đổi CTV của đơn";
}

const DONE: Readonly<Record<Exclude<AffiliateChangeRequest["status"], "open">, string>> = {
  approved: "đã duyệt",
  rejected: "đã từ chối",
  cancelled: "đã hủy",
};

/** Đề nghị đã có người xử lý: ai, lúc nào, vì sao. Còn mở → undefined. */
function handledBy(r: AffiliateChangeRequest): string | undefined {
  if (r.status === "open") return undefined;
  const when = r.decidedAt === undefined ? "" : ` lúc ${formatDateTime(r.decidedAt)}`;
  const why = r.decisionNote === undefined || r.decisionNote === "" ? "" : ` Lý do: ${r.decisionNote}`;
  return `${r.decidedByName ?? "Người khác"} ${DONE[r.status]} đề nghị này${when}.${why}`;
}

/**
 * Vì sao chưa quyết được đề nghị. `latest`: bản vừa đọc lại, null khi không đọc được; `ctv`: trạng thái CTV lúc này.
 * `done`: đề nghị đã có người xử lý, không còn gì để bấm.
 */
export function decideProblem(
  e: unknown,
  sent: AffiliateChangeRequest,
  latest: AffiliateChangeRequest | null,
  ctv: AffiliateStatus | undefined,
): { text: string; done: boolean } | undefined {
  const taken = latest === null ? undefined : handledBy(latest);
  if (taken !== undefined) return { text: taken, done: true };
  if (!(e instanceof ApiError)) return undefined;
  if (e.code === "self_approval") return { text: TEXT_SELF_REQUEST, done: false };
  if (e.code === "attribution_locked")
    return { text: "Đơn đã giao nên bạn chưa đủ quyền duyệt. Nhờ Chủ shop duyệt.", done: false };
  if (e.code === "affiliate_buyer") return { text: `${errorMessage(e)}. Chỉ còn từ chối đề nghị.`, done: false };
  if (isConflict(e) && latest?.buyerTotal !== undefined && latest.buyerTotal > (sent.buyerTotal ?? 0))
    return {
      text: `Người mua vừa mua thêm: trước ${formatMoney(sent.buyerTotal ?? 0)}, nay ${formatMoney(latest.buyerTotal)}. Xem lại rồi bấm lần nữa.`,
      done: false,
    };
  if (isConflict(e)) {
    const text =
      latest?.version !== sent.version
        ? "Đề nghị vừa đổi. Đã tải bản mới, xem lại rồi bấm lần nữa."
        : "Đơn đã đổi CTV sau lúc đề nghị. Từ chối đề nghị này rồi gửi đề nghị mới.";
    return { text, done: false };
  }
  if (e.code !== "invalid_transition") return undefined;
  const why =
    ctv === "suspended"
      ? "CTV đang tạm dừng nên chưa duyệt được. Kích hoạt lại CTV hoặc từ chối đề nghị."
      : ctv !== undefined && ctv !== "active"
        ? "CTV không còn hoạt động nên không duyệt được. Chỉ còn từ chối đề nghị."
        : "Đơn hoặc CTV đã đổi trạng thái nên không duyệt được. Xem lại đơn, hoặc từ chối đề nghị.";
  return { text: why, done: false };
}

/** Người mua đã mua bao nhiêu qua CTV của đề nghị. */
export const buyerText = (r: AffiliateChangeRequest): string | undefined =>
  r.buyerTotal === undefined
    ? undefined
    : `Người mua đã mua ${formatMoney(r.buyerTotal)} qua CTV này${r.overThreshold === true ? ", đã tới mốc giữ" : ""}.`;

/** Số CCCD đã có hồ sơ khác dùng: hồ sơ nào, còn nợ bao nhiêu. */
export function duplicateIdentity(e: unknown): { id: string; text: string } | null {
  if (!(e instanceof ApiError) || e.code !== "duplicate_identity") return null;
  const { affiliateId, affiliateCode, debtAmount } = e.details;
  const where = typeof affiliateCode === "string" ? affiliateCode : "chưa có mã";
  const debt = typeof debtAmount === "number" ? ` CTV đó đã đóng, còn nợ ${formatMoney(debtAmount)}.` : "";
  return {
    id: typeof affiliateId === "string" ? affiliateId : "",
    text: `CCCD này đã dùng ở hồ sơ ${where}.${debt}`,
  };
}

export const sameText = (o: AttributionBuyerOrder) =>
  o.samePhone && o.sameAddress ? "Cùng SĐT, cùng địa chỉ" : o.samePhone ? "Cùng SĐT" : "Cùng địa chỉ";

/** Bốn số để soát một khoản chi. */
export function reviewCounts(p: Payout): { orders: string; marks: string[] } {
  return {
    orders: `${String(p.orderCount)} đơn, ${String(p.recipientCount)} người nhận`,
    marks: [
      ...(p.staffAssignedCount > 0 ? [`${String(p.staffAssignedCount)} đơn gắn tay`] : []),
      ...(p.releasedCount > 0 ? [`${String(p.releasedCount)} đơn từng giữ`] : []),
    ],
  };
}
