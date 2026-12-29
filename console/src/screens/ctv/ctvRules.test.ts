// Luật của hồ sơ CTV (plan việc 2): nút nào hiện, khóa vì sao; xem trước số dư khi điều chỉnh.
import { describe, expect, it } from "vitest";
import type { AffiliateDetail, AffiliateStatus } from "../../api";
import {
  actionsOf,
  adjustPreview,
  approveReasonError,
  identityNext,
  identityWarning,
  longNumberError,
  primaryOf,
  refLink,
  validateAdjust,
} from "./ctvRules";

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
  it("Chờ duyệt chưa xác thực: vẫn Duyệt được, Duyệt là nút chính", () => {
    expect(of(detail("pending"), "approve")).toEqual({ id: "approve" });
    expect(primaryOf(actionsOf(detail("pending"), can(ALL)))?.id).toBe("approve");
    expect(of(detail("pending"), "verify")).toEqual({ id: "verify" });
  });

  it("Chờ duyệt đã xác thực: Duyệt được, không còn Xác thực", () => {
    const d = detail("pending", { identityVerified: true });
    expect(of(d, "approve")).toEqual({ id: "approve" });
    expect(ids(d)).toEqual(["approve", "edit", "reject", "adjust"]);
  });

  it("đủ người giai đoạn thử: Duyệt và Kích hoạt lại khóa", () => {
    const why = "Đã đủ 30 CTV đang hoạt động của giai đoạn thử";
    expect(of(detail("pending", { identityVerified: true }), "approve", 30)?.locked).toBe(why);
    expect(of(detail("suspended"), "resume", 30)?.locked).toBe(why);
  });

  it("Đang hoạt động: Tạm dừng, Đóng, Đổi mã", () => {
    expect(ids(detail("active"))).toEqual(["edit", "suspend", "close", "code", "adjust"]);
  });

  it("Tạm dừng: Kích hoạt lại, Đóng, Đổi mã", () => {
    expect(ids(detail("suspended"))).toEqual(["resume", "edit", "close", "code", "adjust"]);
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

  it("Sửa thông tin: mọi trạng thái chưa xóa, cần affiliate.manage", () => {
    for (const status of ["pending", "active", "suspended", "closed", "rejected"] as const)
      expect(ids(detail(status))).toContain("edit");
    expect(ids(detail("active"), ["affiliate.adjust", "affiliate.settings.manage"])).not.toContain("edit");
    expect(ids(detail("rejected", { erasedAt: "2026-12-20T00:00:00Z" }))).not.toContain("edit");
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

describe("sửa thông tin: báo mất xác thực", () => {
  const who = (status: AffiliateStatus, identityVerified = true) =>
    detail(status, { identityVerified, fullName: "Nguyễn Thị A", phone: "+84912345678" }).affiliate;
  const same = { fullName: "Nguyễn Thị A", phone: "0912 345 678" };

  it("không đổi họ tên, SĐT (kể cả viết khác dạng) thì không báo", () => {
    expect(identityWarning(who("active"), same)).toBeNull();
    expect(identityWarning(who("active"), { fullName: "  Nguyễn   Thị A ", phone: "+84 912.345.678" })).toBeNull();
    expect(identityWarning(who("active"), { ...same, phone: "84912345678" })).toBeNull();
  });

  it("đổi họ tên hoặc SĐT thì báo, câu theo trạng thái", () => {
    expect(identityWarning(who("active"), { ...same, fullName: "Nguyễn Thị B" })).toBe(
      "Lưu xong mất xác thực danh tính, phải xác thực lại mới chi được.",
    );
    expect(identityWarning(who("suspended"), { ...same, phone: "0987654321" })).toBe(
      "Lưu xong mất xác thực danh tính, phải xác thực lại mới chi được.",
    );
    expect(identityWarning(who("pending"), { ...same, phone: "0987654321" })).toBe(
      "Lưu xong mất xác thực danh tính, phải xác thực lại mới chi được.",
    );
    for (const status of ["closed", "rejected"] as const)
      expect(identityWarning(who(status), { ...same, fullName: "Trần B" })).toBe(
        "Lưu xong mất xác thực danh tính, hồ sơ này không xác thực lại được.",
      );
  });

  it("chưa xác thực thì không có gì để mất", () => {
    expect(identityWarning(who("pending", false), { fullName: "Trần B", phone: "0987654321" })).toBeNull();
  });
});

describe("ghi chú, lý do có dãy số dài (hasLongNumber của máy chủ)", () => {
  it.each([
    "CCCD 001122334",
    "SĐT 0987 000 111",
    "0987.000.111",
    "0987-000-111",
    "0987\u2013000\u2014111",
    "0987\u00a0000\n111",
    "Gọi ngày 26-12-2026 9 giờ",
  ])("chặn: %j", (s) => {
    expect(longNumberError(s)).toBeDefined();
    expect(approveReasonError(`${s} đã hỏi CTV`)).toBe(longNumberError(s));
  });

  it.each([
    "Mã phiếu 12345678",
    "Gọi ngày 26-12-2026",
    "Gọi 26/12/2026 lúc 9 giờ",
    "1234/56789",
    "12345678 và 12345678",
    "",
  ])("không chặn nhầm: %j", (s) => {
    expect(longNumberError(s)).toBeUndefined();
  });

  it("10 đến 500 ký tự, bỏ khoảng trắng hai đầu, biểu tượng tính là 1", () => {
    expect(approveReasonError(`  ${"ă".repeat(9)}  `)).toMatch(/ít nhất 10/u);
    expect(approveReasonError("ă".repeat(10))).toBeUndefined();
    expect(approveReasonError("😀".repeat(500))).toBeUndefined();
    expect(approveReasonError("a".repeat(501))).toBe("Lý do dài 501 ký tự, tối đa 500");
  });
});

describe("refLink", () => {
  it("dựng link theo tên miền website của shop, giữ trang đích và tham số có sẵn", () => {
    expect(refLink("web.elimaz.com.vn", "NAM001")).toBe("https://web.elimaz.com.vn/?ref=NAM001");
    expect(refLink("web.elimaz.com.vn", "NAM001", "/san-pham/vay?mau=den")).toBe(
      "https://web.elimaz.com.vn/san-pham/vay?mau=den&ref=NAM001",
    );
  });
});

it.each([
  [{ exists: false, verified: false, holderMatches: false }, "Duyệt thông tin"],
  [{ exists: true, verified: false, holderMatches: true }, "Duyệt thông tin"],
  [{ exists: true, verified: false, holderMatches: false }, "Vào Thao tác"],
  [{ exists: true, verified: true, holderMatches: true }, "Vào Thao tác"],
])("việc phải làm để xác thực: %o", (p, start) => {
  expect(identityNext(p).startsWith(start)).toBe(true);
});
