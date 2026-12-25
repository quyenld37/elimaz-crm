// Luật của hồ sơ CTV (plan việc 2): nút nào hiện, khóa vì sao; xem trước số dư khi điều chỉnh.
import { describe, expect, it } from "vitest";
import type { AffiliateDetail, AffiliateStatus } from "../../api";
import { actionsOf, adjustPreview, validateAdjust } from "./ctvRules";

const ALL = ["affiliate.manage", "affiliate.adjust", "affiliate.settings.manage"];
const can = (perms: readonly string[]) => (p: string) => perms.includes(p);

function detail(
  status: AffiliateStatus,
  more: Partial<AffiliateDetail["affiliate"]> = {},
  approved = 0,
): Pick<AffiliateDetail, "affiliate" | "balances"> {
  return {
    affiliate: {
      id: "1",
      fullName: "Nguyễn Thị A",
      tier: "ctv",
      status,
      statusReason: "",
      appliedVia: "staff",
      identityVerified: status !== "pending",
      termsAccepted: false,
      createdAt: "2026-12-01T00:00:00Z",
      version: 1,
      ...more,
    },
    balances: { estimated: 0, pending: 0, approved, paid: 0, taxWithheld: 0 },
  };
}

const ids = (d: ReturnType<typeof detail>, perms = ALL, full: number | null = null) =>
  actionsOf(d, can(perms), full).map((a) => a.id);
const of = (d: ReturnType<typeof detail>, id: string, full: number | null = null) =>
  actionsOf(d, can(ALL), full).find((a) => a.id === id);

describe("actionsOf", () => {
  it("Chờ duyệt chưa xác thực: Duyệt khóa kèm lý do", () => {
    expect(of(detail("pending"), "approve")?.locked).toBe("Cần xác thực danh tính trước");
    expect(of(detail("pending"), "verify")).toEqual({ id: "verify" });
  });

  it("Chờ duyệt đã xác thực: Duyệt được, không còn Xác thực", () => {
    const d = detail("pending", { identityVerified: true });
    expect(of(d, "approve")).toEqual({ id: "approve" });
    expect(ids(d)).toEqual(["approve", "reject", "adjust"]);
  });

  it("đủ người giai đoạn thử: Duyệt và Kích hoạt lại khóa", () => {
    const why = "Đã đủ 30 CTV đang hoạt động của giai đoạn thử";
    expect(of(detail("pending", { identityVerified: true }), "approve", 30)?.locked).toBe(why);
    expect(of(detail("suspended"), "resume", 30)?.locked).toBe(why);
  });

  it("Đang hoạt động: Tạm dừng, Đóng, Đổi mã", () => {
    expect(ids(detail("active"))).toEqual(["suspend", "close", "code", "adjust"]);
  });

  it("Tạm dừng: Kích hoạt lại, Đóng, Đổi mã", () => {
    expect(ids(detail("suspended"))).toEqual(["resume", "close", "code", "adjust"]);
  });

  it("đổi SĐT (mất xác thực) thì phải xác thực lại", () => {
    expect(ids(detail("active", { identityVerified: false }))[0]).toBe("verify");
  });

  it("Đã đóng, Từ chối: Xóa được khi hết số dư, còn số dư thì khóa", () => {
    expect(of(detail("closed"), "erase")).toEqual({ id: "erase" });
    expect(of(detail("rejected"), "erase")).toEqual({ id: "erase" });
    expect(of(detail("closed", {}, -50_000), "erase")?.locked).toBe("Còn số dư, chưa xóa được");
    expect(of(detail("closed", {}, 100_000), "erase")?.locked).toBe("Còn số dư, chưa xóa được");
    expect(of(detail("active"), "erase")).toBeUndefined();
  });

  it("đã xóa: không nút nào", () => {
    expect(ids(detail("closed", { erasedAt: "2026-12-20T00:00:00Z" }))).toEqual([]);
  });

  it("thiếu quyền thì ẩn", () => {
    expect(ids(detail("active"), ["affiliate.manage"])).not.toContain("adjust");
    expect(ids(detail("active"), ["affiliate.adjust"])).toEqual(["adjust"]);
    expect(ids(detail("closed"), ["affiliate.manage"])).not.toContain("erase");
    expect(ids(detail("active"), ["affiliate.read"])).toEqual([]);
  });
});

describe("điều chỉnh số dư", () => {
  it("số dư trước và sau", () => {
    expect(adjustPreview(100_000, "sub", 150_000)).toBe(-50_000);
    expect(adjustPreview(100_000, "add", 150_000)).toBe(250_000);
  });

  it("lý do 9 chữ thì không lưu được, 10 chữ thì được", () => {
    const draft = { sign: "add" as const, amount: "100.000", reason: "123456789" };
    expect(validateAdjust(draft).reason).toBeDefined();
    expect(validateAdjust({ ...draft, reason: "1234567890" })).toEqual({});
    expect(validateAdjust({ ...draft, reason: "  123456789  " }).reason).toBeDefined();
  });

  it("số tiền lớn hơn 0, tối đa 50 triệu", () => {
    const reason = "Thưởng thêm đợt Tết";
    for (const amount of ["", "0", "abc", "50.000.001"])
      expect(validateAdjust({ sign: "add", amount, reason }).amount).toBeDefined();
    expect(validateAdjust({ sign: "sub", amount: "50.000.000", reason })).toEqual({});
  });
});
