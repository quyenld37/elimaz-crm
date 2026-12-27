// Sổ hoa hồng (plan việc 4): phép tính trong "Vì sao ra số này" lấy nguyên số máy chủ trả; chờ duyệt ghi ngày và đang
// chờ gì; đơn đã có người khác xử lý thì nói ai, lúc nào, lý do.
import { describe, expect, it } from "vitest";
import type { Attribution, Commission, CommissionDetail } from "../../api";
import { explain, handledText, reasonError, waitingOf, type Step } from "./commissionRules";

const NOW = Date.parse("2026-12-25T03:00:00Z");

const commission = (more: Partial<Commission> = {}): Commission => ({
  id: "c1",
  orderId: "o1",
  orderCode: "DH1",
  orderItemId: "i1",
  affiliateId: "a1",
  affiliateCode: "HANH001",
  affiliateName: "Nguyễn Thị Hạnh",
  sku: "SKU-1",
  productName: "Sơ mi linen",
  quantity: 1,
  eligibleAmount: 409_000,
  rateBp: 1000,
  amount: 40_900,
  reversedAmount: 0,
  returnedQty: 0,
  status: "pending",
  cancelReason: "",
  reviewStatus: "ok",
  deliveredAt: "2026-12-20T03:00:00Z",
  approveAfter: "2027-01-03T03:00:00Z",
  createdAt: "2026-12-18T03:00:00Z",
  ...more,
});

const detail = (
  c: Partial<Commission> = {},
  attribution: Partial<Attribution> = {},
  payouts: CommissionDetail["payouts"] = [],
): CommissionDetail => ({
  commission: commission(c),
  attribution: {
    id: "at1",
    orderId: "o1",
    orderCode: "DH1",
    orderStatus: "delivered",
    affiliateId: "a1",
    affiliateCode: "HANH001",
    affiliateName: "Nguyễn Thị Hạnh",
    sourceType: "code",
    model: "last_click",
    windowDays: 7,
    reviewStatus: "ok",
    reviewReason: "",
    attributedAt: "2026-12-18T03:00:00Z",
    commission: 40_900,
    version: 1,
    ...attribution,
  },
  ledger: [],
  payouts,
});

const facts = (steps: readonly Step[], title: string) => steps.find((s) => s.title === title)?.facts ?? [];
const fact = (steps: readonly Step[], title: string, label: string) =>
  facts(steps, title).find((f) => f.label === label);
const everything = (steps: readonly Step[]) => JSON.stringify(steps);

describe("explain", () => {
  it("đơn 1 món: tiền tính × tỷ lệ = hoa hồng, đúng ba số máy chủ trả", () => {
    const s = explain(detail(), NOW);
    expect(s.map((x) => x.title)).toEqual([
      "Khách đến từ đâu",
      "Tỷ lệ áp dụng",
      "Phép tính",
      "Hoàn hàng",
      "Được duyệt",
      "Kỳ chi",
    ]);
    expect(facts(s, "Phép tính")).toEqual([
      { label: "Tiền tính hoa hồng", money: 409_000 },
      { label: "Tỷ lệ", text: "10%" },
      { label: "Hoa hồng", money: 40_900 },
    ]);
  });

  it("nêu tên quy tắc đã áp; máy chủ không trả tên thì không đoán", () => {
    const named = explain({ ...detail(), ruleName: "Mặc định 10%" }, NOW);
    expect(facts(named, "Tỷ lệ áp dụng")).toEqual([
      { label: "Quy tắc", text: "Mặc định 10%" },
      { label: "Tỷ lệ", text: "10%" },
    ]);
    expect(fact(explain(detail(), NOW), "Tỷ lệ áp dụng", "Quy tắc")).toBeUndefined();
  });

  it("máy chủ làm tròn khác phép nhân thì vẫn hiện số của máy chủ", () => {
    const s = explain(detail({ amount: 40_901, rateBp: 1000 }), NOW);
    expect(fact(s, "Phép tính", "Hoa hồng")?.money).toBe(40_901);
  });

  it("đơn 5 món: dòng này 5 món, cả đơn lấy số của ghi nhận, không tự cộng", () => {
    const s = explain(
      detail({ quantity: 5, eligibleAmount: 1_000_000, amount: 100_000 }, { commission: 260_000 }),
      NOW,
    );
    expect(fact(s, "Phép tính", "Số lượng")?.text).toBe("5 món");
    expect(fact(s, "Hoàn hàng", "Cả đơn sau khi trừ hoàn")?.money).toBe(260_000);
  });

  it("hoàn 1 trong 2 món: số đã trừ là số máy chủ trả", () => {
    const s = explain(detail({ quantity: 2, returnedQty: 1, reversedAmount: 20_451 }, { commission: 20_449 }), NOW);
    expect(fact(s, "Hoàn hàng", "Khách trả")?.text).toBe("1 trong 2 món");
    expect(fact(s, "Hoàn hàng", "Đã trừ hoa hồng")?.money).toBe(-20_451);
    expect(fact(s, "Hoàn hàng", "Cả đơn sau khi trừ hoàn")?.money).toBe(20_449);
    expect(fact(s, "Phép tính", "Hoa hồng")?.money).toBe(40_900);
  });

  it("đã trả rồi mới hoàn: nói thu lại ở kỳ sau, vẫn hiện kỳ đã chi", () => {
    const s = explain(
      detail(
        { status: "paid", returnedQty: 1, reversedAmount: 40_900, approvedAt: "2026-11-20T03:00:00Z" },
        { commission: 0 },
        [{ payoutId: "p1", period: "2026-11", status: "paid", paidAt: "2026-12-05T03:00:00Z", referenceLast4: "4821" }],
      ),
      NOW,
    );
    expect(s.find((x) => x.title === "Hoàn hàng")?.note).toBe("Đã chi rồi mới hoàn: số này bị thu lại ở kỳ sau.");
    expect(facts(s, "Kỳ chi")).toEqual([
      { label: "Kỳ 11/2026", text: "Đã trả ngày 05/12/2026, mã chuyển khoản ••4821" },
    ]);
  });

  it("chưa có quy tắc: ghi Chưa có quy tắc, không có số 0 nào ở phép tính", () => {
    const c: Partial<Commission> = { status: "estimated" };
    const d = detail(c, { commission: 0 });
    delete d.commission.rateBp;
    delete d.commission.amount;
    delete d.commission.approveAfter;
    delete d.commission.deliveredAt;
    const s = explain(d, NOW);
    expect(fact(s, "Tỷ lệ áp dụng", "Tỷ lệ")?.text).toBe("Chưa có quy tắc");
    expect(fact(s, "Phép tính", "Hoa hồng")).toEqual({ label: "Hoa hồng", text: "Chưa có quy tắc" });
    expect(facts(s, "Phép tính").some((f) => f.money === 0)).toBe(false);
    expect(fact(s, "Hoàn hàng", "Cả đơn sau khi trừ hoàn")).toBeUndefined();
  });

  it("ai xử lý, lúc nào, lý do hiện ở phần khách đến từ đâu", () => {
    const s = explain(
      detail(
        {},
        { sourceType: "staff", reviewedByName: "Thu Hà", reviewedAt: "2026-12-24T03:00:00Z", reviewNote: "Khách quen" },
      ),
      NOW,
    );
    expect(fact(s, "Khách đến từ đâu", "Người xử lý")?.text).toBe("Thu Hà · 24/12/2026");
    expect(fact(s, "Khách đến từ đâu", "Lý do")?.text).toBe("Khách quen");
  });

  it("không nhắc tiền thu hộ ở trạng thái nào", () => {
    for (const status of ["estimated", "pending", "approved", "paid", "cancelled"] as const)
      expect(everything(explain(detail({ status }), NOW))).not.toMatch(/thu hộ|COD/iu);
  });
});

describe("waitingOf: chờ duyệt ghi ngày và đang chờ gì", () => {
  it("chưa hết hạn chờ: ngày sẽ duyệt, số ngày lấy từ hai mốc của máy chủ", () => {
    expect(waitingOf(commission(), NOW)).toEqual({
      date: "Duyệt ngày 03/01/2027",
      reason: "Chờ hết 14 ngày đổi trả",
    });
  });

  it("đã qua ngày mà chưa duyệt: do phiếu trả đang mở", () => {
    expect(waitingOf(commission({ approveAfter: "2026-12-20T03:00:00Z" }), NOW)).toEqual({
      date: "Đã qua ngày 20/12/2026",
      reason: "Đơn có phiếu trả hàng đang mở thì chưa duyệt",
    });
  });

  it("đơn đang giữ lại: chờ người xem", () => {
    expect(waitingOf(commission({ reviewStatus: "held" }), NOW)?.reason).toBe("Đơn đang giữ lại, chờ xử lý ở Cần xem");
  });

  it("không ở Chờ duyệt thì không có", () => {
    for (const status of ["estimated", "approved", "paid", "cancelled"] as const)
      expect(waitingOf(commission({ status }), NOW)).toBeNull();
  });
});

describe("Cần xem", () => {
  it("người khác xử lý trước: ai, lúc nào, lý do", () => {
    const a = detail(
      {},
      {
        reviewStatus: "rejected",
        reviewedByName: "Minh Anh",
        reviewedAt: "2026-12-25T02:00:00Z",
        reviewNote: "Đơn ảo",
      },
    ).attribution;
    expect(handledText(a)).toBe("Minh Anh đã xử lý ngày 25/12/2026: Không tính. Lý do: Đơn ảo");
    expect(handledText({ ...a, reviewStatus: "ok", reviewNote: "" })).toBe(
      "Minh Anh đã xử lý ngày 25/12/2026: Cho tính.",
    );
  });

  it("lý do Không tính: từ 3 đến 500 chữ, đếm theo ký tự", () => {
    expect(reasonError("  ab ")).toBeDefined();
    expect(reasonError("abc")).toBeUndefined();
    expect(reasonError("ố".repeat(500))).toBeUndefined();
    expect(reasonError("ố".repeat(501))).toBeDefined();
  });
});
