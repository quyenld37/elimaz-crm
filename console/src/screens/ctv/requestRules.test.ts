// Chữ và luật của việc 11: vì sao chưa quyết được đề nghị, trùng CCCD, bốn số soát của khoản chi, chữ của sổ tiền.
import { describe, expect, it } from "vitest";
import { ApiError, errorMessage, paidCommissionText } from "../../app/errors";
import { ledgerText } from "./ctvRules";
import type { ChangeRequest, LedgerRow, PayoutRow } from "./newApi";
import { TEXT_SELF_REQUEST, decideProblem, duplicateIdentity, longReasonError, reviewCounts } from "./requestRules";

const err = (code: string, status = 409, details: Record<string, unknown> = {}) =>
  new ApiError({ status, code, details });
const request = (more: Partial<ChangeRequest> = {}): ChangeRequest => ({
  id: "r1",
  kind: "attribution",
  status: "open",
  affiliateId: "a1",
  affiliateName: "CTV Thử",
  reason: "Khách quên nhập mã",
  requestedBy: "u2",
  requestedByName: "Thu Hà",
  requestedAt: "2026-12-28T02:00:00Z",
  canDecide: true,
  version: 1,
  ...more,
});

describe("decideProblem", () => {
  const sent = request();
  it("người khác xử lý trước: nói ai, lúc nào, vì sao, không bấm được nữa", () => {
    const latest = request({
      status: "rejected",
      version: 2,
      decidedByName: "Minh Anh",
      decidedAt: "2026-12-28T03:15:00Z",
      decisionNote: "Khách không quen CTV này",
    });
    const p = decideProblem(err("version_conflict"), sent, latest, "active");
    expect(p?.done).toBe(true);
    expect(p?.text).toMatch(/^Minh Anh đã từ chối đề nghị này lúc .*10:15.*\. Lý do: Khách không quen CTV này$/u);
  });
  it("tự duyệt, người mua là CTV, CTV tạm dừng: mỗi ca một câu", () => {
    expect(decideProblem(err("self_approval", 403), sent, sent, "active")?.text).toBe(TEXT_SELF_REQUEST);
    expect(decideProblem(err("attribution_locked"), sent, sent, "active")?.text).toContain("Nhờ Chủ shop duyệt");
    expect(decideProblem(err("affiliate_buyer"), sent, sent, "active")?.text).toContain("Người mua của đơn này là CTV");
    expect(decideProblem(err("invalid_transition", 422), sent, sent, "suspended")?.text).toContain("đang tạm dừng");
    expect(decideProblem(err("invalid_transition", 422), sent, sent, "closed")?.text).toContain("không còn hoạt động");
  });
  it("409: đề nghị đổi, hay đơn đã đổi CTV", () => {
    expect(decideProblem(err("version_conflict"), sent, request({ version: 2 }), "active")?.text).toContain(
      "Đề nghị vừa đổi",
    );
    expect(decideProblem(err("version_conflict"), sent, sent, "active")?.text).toContain("Đơn đã đổi CTV");
  });
  it("lỗi khác dùng câu chung", () => {
    expect(decideProblem(err("internal", 500), sent, sent, "active")).toBeUndefined();
  });
});

it("lý do: 10 đến 500 chữ sau khi bỏ khoảng trắng", () => {
  expect(longReasonError(`  ${"ă".repeat(9)} `)).toBeDefined();
  expect(longReasonError("ă".repeat(10))).toBeUndefined();
  expect(longReasonError("a".repeat(501))).toBeDefined();
});

it("trùng CCCD: nói hồ sơ nào, còn nợ bao nhiêu", () => {
  const e = err("duplicate_identity", 409, { affiliateId: "a9", affiliateCode: "SEN001", debtAmount: 74_500 });
  expect(duplicateIdentity(e)).toEqual({
    id: "a9",
    text: "CCCD này đã dùng ở hồ sơ SEN001. CTV đó đã đóng, còn nợ 74.500đ.",
  });
  expect(duplicateIdentity(err("duplicate_identity", 409, { affiliateId: "a9" }))?.text).toBe(
    "CCCD này đã dùng ở hồ sơ chưa có mã.",
  );
  expect(duplicateIdentity(err("not_found", 404))).toBeNull();
});

it("bốn số soát; máy chủ chưa trả thì không hiện", () => {
  const p = { orderCount: 5, recipientCount: 1, staffAssignedCount: 2, releasedCount: 0 } as PayoutRow;
  expect(reviewCounts(p)).toEqual({ orders: "5 đơn, 1 người nhận", marks: ["2 đơn gắn tay"] });
  expect(reviewCounts({} as PayoutRow)).toBeNull();
});

it("sổ tiền: Hoàn hàng và Không tính là hai chữ, không rõ lý do thì chữ trung tính", () => {
  const row = (kind: LedgerRow["kind"], reasonCode?: string) =>
    ledgerText({ kind, ...(reasonCode === undefined ? {} : { reasonCode }) } as LedgerRow);
  expect(row("reversal", "fully_returned")).toBe("Hoàn hàng");
  expect(row("reversal", "attribution_rejected")).toBe("Không tính");
  expect(row("clawback", "partially_returned")).toBe("Thu hồi · Hoàn hàng");
  expect(row("reversal")).toBe("Trừ hoa hồng");
  expect(row("reversal", "ma_moi_chua_biet")).toBe("Trừ hoa hồng");
  expect(row("accrual", "fully_returned")).toBe("Ghi nhận");
});

it("đơn đã trả hoa hồng: câu có số tiền; máy chủ không gửi số thì vẫn đọc được", () => {
  const e = err("affiliate_commission_paid", 409, { paidCommissionAmount: 500_000 });
  expect(errorMessage(e)).toBe(
    "Đơn này đã trả 500.000đ hoa hồng. Việc này làm shop phải hoàn tiền, chỉ Chủ shop làm được.",
  );
  expect(paidCommissionText(e, "Chỉ Chủ shop lập được phiếu hoàn tiền.")).toBe(
    "Đơn này đã trả 500.000đ hoa hồng. Chỉ Chủ shop lập được phiếu hoàn tiền.",
  );
  expect(errorMessage(err("affiliate_commission_paid"))).toMatch(/^Đơn này đã trả hoa hồng\./u);
});
