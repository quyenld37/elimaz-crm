// Kỳ chi (plan docs/plan/ctv.md việc 5): nút nào hiện, khóa vì sao, khớp luật của internal/modules/affiliate/payouts.go.
import { describe, expect, it } from "vitest";
import type { AffiliateSettings, Payout, PayoutRun } from "../../api";
import {
  createProblem,
  endedMonths,
  failError,
  groupPayouts,
  noteError,
  paidAtOf,
  runActions,
  runSteps,
  validatePaid,
  vnToday,
  whyNotPaid,
  type RunActionId,
} from "./payoutRules";

const run = (more: Partial<PayoutRun> = {}): PayoutRun => ({
  id: "r1",
  period: "2026-11",
  kind: "real",
  status: "draft",
  threshold: 200_000,
  tax: { rateBp: 1000, threshold: 5_000_000, confirmedAt: "2026-12-01T03:00:00Z" },
  preparedBy: "ke-toan",
  preparedAt: "2026-12-02T03:00:00Z",
  payable: 12,
  netTotal: 6_120_000,
  paidCount: 0,
  version: 3,
  ...more,
});
const settings = (more: Partial<AffiliateSettings> = {}) => ({
  twoPersonPayout: true,
  payoutsLocked: false,
  tax: { rateBp: 1000, threshold: 5_000_000, confirmedAt: "2026-12-01T03:00:00Z" },
  ...more,
});
const payout = (more: Partial<Payout> = {}): Payout => ({
  id: "p1",
  runId: "r1",
  affiliateId: "a1",
  affiliateCode: "HANH001",
  affiliateName: "Nguyễn Thị Hạnh",
  orderCount: 3,
  recipientCount: 3,
  staffAssignedCount: 0,
  releasedCount: 0,
  trial: false,
  gross: 500_000,
  taxWithheld: 0,
  net: 500_000,
  status: "draft",
  blockedReasons: [],
  blockedLabels: [],
  carryReason: "",
  failedReason: "",
  version: 1,
  ...more,
});
const all = () => true;
const without = (p: string) => (x: string) => x !== p;
const ids = (a: ReturnType<typeof runActions>) => a.map((x) => x.id);
const lockOf = (a: ReturnType<typeof runActions>, id: RunActionId) => {
  const hit = a.find((x) => x.id === id);
  if (hit === undefined) throw new Error(`không có nút ${id}`);
  return hit.locked;
};

describe("runActions", () => {
  it("người lập không tự duyệt: Duyệt khóa, nói lý do; người khác thì duyệt được", () => {
    expect(lockOf(runActions(run(), "ke-toan", all, settings()), "approve")).toBe("Người duyệt phải khác người lập");
    expect(lockOf(runActions(run(), "giam-doc", all, settings()), "approve")).toBeUndefined();
    // Cài đặt tắt "hai người duyệt" thì máy chủ cho.
    expect(lockOf(runActions(run(), "ke-toan", all, settings({ twoPersonPayout: false })), "approve")).toBeUndefined();
  });

  it("sổ đang khóa: mọi nút chi khóa và dẫn sang Đối soát", () => {
    const locked = settings({ payoutsLocked: true });
    for (const r of [run(), run({ status: "approved" }), run({ kind: "trial" })]) {
      const pay = runActions(r, "giam-doc", all, locked).filter((a) => a.id !== "cancel");
      expect(pay.length).toBeGreaterThan(0);
      for (const a of pay) {
        expect(a.locked).toMatch(/sổ lệch/u);
        expect(a.reconcile).toBe(true);
      }
    }
  });

  it("chưa xác nhận thuế: kỳ thật không duyệt được; đã xác nhận sau khi lập thì phải Làm mới", () => {
    const tax = { rateBp: 1000, threshold: 5_000_000 };
    const r = run({ tax });
    expect(lockOf(runActions(r, "giam-doc", all, settings({ tax })), "approve")).toMatch(/Chưa xác nhận.*thuế/u);
    expect(lockOf(runActions(r, "giam-doc", all, settings()), "approve")).toMatch(/Làm mới/u);
  });

  it("có khoản đã trả: không hủy được", () => {
    const r = run({ status: "approved", paidCount: 1 });
    expect(lockOf(runActions(r, "giam-doc", all, settings()), "cancel")).toMatch(/đã trả/u);
    expect(lockOf(runActions(run({ status: "approved" }), "giam-doc", all, settings()), "cancel")).toBeUndefined();
  });

  it("kỳ thử: không Duyệt, không ghi đã trả, không ghi lỗi, không xuất; có Đối soát thử xong", () => {
    const a = ids(runActions(run({ kind: "trial" }), "ke-toan", all, settings()));
    expect(a).toContain("complete");
    for (const id of ["approve", "paid", "failed", "export"] as const) expect(a).not.toContain(id);
  });

  it("đã duyệt: hết Làm mới, Duyệt; có xuất, ghi đã trả, ghi lỗi. Kỳ nháp chưa xuất, chưa ghi được", () => {
    expect(ids(runActions(run({ status: "approved" }), "giam-doc", all, settings()))).toEqual([
      "cancel",
      "export",
      "paid",
      "failed",
    ]);
    expect(ids(runActions(run(), "giam-doc", all, settings()))).toEqual(["refresh", "cancel", "approve"]);
  });

  it("đã đóng chỉ còn xuất lại; đã hủy, kỳ thử đã đóng thì không còn nút nào", () => {
    expect(ids(runActions(run({ status: "closed", paidCount: 12 }), "x", all, settings()))).toEqual(["export"]);
    expect(runActions(run({ status: "cancelled" }), "x", all, settings())).toEqual([]);
    expect(runActions(run({ kind: "trial", status: "closed" }), "x", all, settings())).toEqual([]);
  });

  it("thiếu quyền thì ẩn hẳn nút của quyền đó", () => {
    const approved = run({ status: "approved" });
    expect(ids(runActions(run(), "x", without("affiliate.payout.prepare"), settings()))).toEqual(["approve"]);
    expect(ids(runActions(run(), "x", without("affiliate.payout.approve"), settings()))).toEqual(["refresh", "cancel"]);
    expect(ids(runActions(approved, "x", without("affiliate.payout_profile.read"), settings()))).not.toContain(
      "export",
    );
    expect(ids(runActions(approved, "x", without("affiliate.payout.approve"), settings()))).toEqual([
      "cancel",
      "export",
    ]);
  });

  it("chưa đọc được cài đặt: không mở nút chi nào", () => {
    for (const a of runActions(run(), "x", all, undefined).filter((x) => x.id !== "cancel"))
      expect(a.locked).toMatch(/cài đặt/u);
  });

  it("không có khoản nào để chi thì không duyệt", () => {
    expect(lockOf(runActions(run({ payable: 0, netTotal: 0 }), "x", all, settings()), "approve")).toMatch(/Không có/u);
  });
});

describe("bảng khoản", () => {
  it("khoản chi được ở trên; lỗi, bị chặn, dồn gom xuống dưới, không khoản nào mất", () => {
    const list = (["draft", "approved", "failed", "blocked", "paid", "carried"] as const).map((status) =>
      payout({ id: status, status }),
    );
    const g = groupPayouts(list);
    expect(g.payable.map((p) => p.id)).toEqual(["draft", "approved", "paid"]);
    expect([g.failed, g.blocked, g.carried].map((x) => x.map((p) => p.id))).toEqual([
      ["failed"],
      ["blocked"],
      ["carried"],
    ]);
  });

  it("lý do không chi: số âm, dưới ngưỡng của kỳ, bị chặn, chuyển lỗi", () => {
    const why = (p: Partial<Payout>) => whyNotPaid(payout(p), 200_000);
    expect(why({ status: "carried", carryReason: "negative_balance" })).toBe("Số dư âm, trừ vào kỳ sau");
    expect(why({ status: "carried", carryReason: "below_threshold" })).toBe("Dưới 200.000đ, dồn sang kỳ sau");
    expect(why({ status: "carried", carryReason: "zero" })).toBe("Số dư bằng 0");
    expect(why({ status: "blocked", blockedLabels: ["Chưa có hồ sơ nhận tiền", "CTV đang tạm dừng"] })).toBe(
      "Chưa có hồ sơ nhận tiền. CTV đang tạm dừng",
    );
    expect(why({ status: "failed", failedReason: "Sai số tài khoản" })).toBe("Sai số tài khoản");
    expect(why({})).toBe("");
  });
});

describe("dải 4 bước", () => {
  const states = (r: PayoutRun) => runSteps(r).map((s) => s.state);
  it("sáng đúng bước đang đứng", () => {
    expect(states(run())).toEqual(["done", "now", "next", "next"]);
    expect(states(run({ status: "approved" }))).toEqual(["done", "done", "now", "next"]);
    expect(states(run({ status: "closed" }))).toEqual(["done", "done", "done", "done"]);
  });
  it("kỳ thử bỏ qua Duyệt và Chuyển khoản", () => {
    expect(states(run({ kind: "trial" }))).toEqual(["done", "skip", "skip", "now"]);
  });
});

describe("ô nhập", () => {
  it("ngày chuyển: không để trống, không sau hôm nay (giờ Việt Nam); mã giao dịch 1 đến 64", () => {
    const today = "2026-12-25";
    expect(validatePaid({ reference: "", date: "" }, today)).toEqual({
      reference: "Nhập mã giao dịch của ngân hàng",
      date: "Chọn ngày chuyển khoản",
    });
    expect(validatePaid({ reference: " FT1 ", date: "2026-12-26" }, today).date).toMatch(/hôm nay/u);
    expect(validatePaid({ reference: "x".repeat(65), date: today }, today).reference).toMatch(/64/u);
    expect(validatePaid({ reference: "x".repeat(64), date: today }, today)).toEqual({});
  });

  it("cùng một ngày luôn ra cùng một giờ gửi đi, để bấm lại giữ nguyên khóa chống trùng", () => {
    expect(paidAtOf("2026-12-25")).toBe("2026-12-24T17:00:00.000Z");
    expect(vnToday(Date.parse("2026-12-24T17:30:00Z"))).toBe("2026-12-25");
  });

  it("lý do chuyển lỗi 3 đến 500 ký tự, đếm theo ký tự chứ không theo byte", () => {
    expect(failError("ab")).toBeDefined();
    expect(failError("ế".repeat(500))).toBeUndefined();
    expect(failError("ế".repeat(501))).toBeDefined();
    expect(noteError("đủ số 9 c")).toBeDefined();
    expect(noteError("Khớp sổ tay kế toán")).toBeUndefined();
    expect(noteError("ế".repeat(1001))).toBeDefined();
  });
});

describe("lập kỳ", () => {
  it("chỉ tháng đã hết theo giờ Việt Nam, mới nhất trước", () => {
    expect(endedMonths(Date.parse("2026-12-31T16:59:00Z")).slice(0, 2)).toEqual(["2026-11", "2026-10"]);
    expect(endedMonths(Date.parse("2026-12-31T17:00:00Z")).slice(0, 2)).toEqual(["2026-12", "2026-11"]);
  });
  it("kỳ đầu phải là kỳ thử đã đóng; một tháng một kỳ mỗi loại, kỳ đã hủy không tính", () => {
    const trial = run({ kind: "trial", status: "closed", period: "2026-10" });
    expect(createProblem("2026-11", "real", [])).toMatch(/kỳ thử/u);
    expect(createProblem("2026-11", "real", [run({ kind: "trial" })])).toMatch(/kỳ thử/u);
    expect(createProblem("2026-11", "trial", [])).toBeUndefined();
    expect(createProblem("2026-11", "real", [trial])).toBeUndefined();
    expect(createProblem("2026-11", "real", [trial, run()])).toMatch(/Đã có kỳ thật/u);
    expect(createProblem("2026-11", "real", [trial, run({ status: "cancelled" })])).toBeUndefined();
  });
});
