// Luật hiển thị của màn Nhân viên: nhãn vai trò · phạm vi, lựa chọn phạm vi, vai trò người sửa
// gán được ở phạm vi nào. API vẫn là nơi quyết; các hàm này chỉ làm mờ lựa chọn chắc chắn bị từ chối.
import { describe, expect, it } from "vitest";
import type { Grant, PermissionInfo, Role, StaffMember } from "../../api";
import {
  ALL_SCOPE,
  inStaffTab,
  isStaffTab,
  staffTabCounts,
  canGrant,
  canGrantSomewhere,
  permissionKinds,
  grantLabel,
  roleHint,
  sameGrant,
  scopeKey,
  scopeLabel,
  scopeOptions,
  warningText,
} from "./staffRules";

const role = (key: string, name: string, permissions: string[], extra: Partial<Role> = {}): Role => ({
  id: `0195f3b2-0000-7000-8000-${key.padStart(12, "0").slice(-12)}`,
  version: 1,
  holderCount: 0,
  key,
  name,
  status: "active",
  customized: false,
  permissions,
  hasColumn: true,
  ...extra,
});
const g = (permission: string, type: Grant["scope"]["type"] = "all", id = ""): Grant => ({
  permission,
  scope: { type, id },
});
const W1 = { type: "warehouse" as const, id: "w1" };
const W2 = { type: "warehouse" as const, id: "w2" };

const member = (grants: StaffMember["grants"]): StaffMember => ({
  id: "u1",
  email: "a@b.vn",
  displayName: "A",
  status: "active",
  version: 1,
  createdAt: "2026-11-18T00:00:00Z",
  grants,
  roleKey: null,
  warehouseIds: null,
  hasOwnPermissions: false,
  isOwner: false,
});

describe("scopeLabel, grantLabel", () => {
  it("toàn shop, kho, Page", () => {
    expect(scopeLabel(ALL_SCOPE)).toBe("Toàn shop");
    expect(scopeLabel(W1)).toBe("Kho w1");
    expect(scopeLabel({ type: "page", id: "p9" })).toBe("Page p9");
  });
  it("tên vai trò theo danh sách vai trò; vai trò lạ hiện khóa", () => {
    const roles = [role("warehouse", "Kho", [])];
    expect(grantLabel({ roleKey: "warehouse", scopeType: "warehouse", scopeId: "w1" }, roles)).toBe("Kho · Kho w1");
    expect(grantLabel({ roleKey: "gone", scopeType: "all", scopeId: "" }, roles)).toBe("gone · Toàn shop");
  });
  it("vai trò tự tạo có chữ (tự tạo)", () => {
    const roles = [role("custom_ab12cd34", "Kho phụ", ["catalog.read"], { customized: true })];
    expect(grantLabel({ roleKey: "custom_ab12cd34", scopeType: "all", scopeId: "" }, roles)).toBe(
      "Kho phụ (tự tạo) · Toàn shop",
    );
  });
});

describe("scopeOptions", () => {
  it("Toàn shop đứng đầu, sau là mọi kho, Page đã có trong grant của bất kỳ ai, không trùng", () => {
    const staff = [
      member([{ roleKey: "warehouse", scopeType: "warehouse", scopeId: "w2" }]),
      member([
        { roleKey: "warehouse", scopeType: "warehouse", scopeId: "w1" },
        { roleKey: "sale", scopeType: "warehouse", scopeId: "w2" },
        { roleKey: "sale", scopeType: "all", scopeId: "" },
      ]),
    ];
    expect(scopeOptions(staff).map(scopeKey)).toEqual(["all:", "warehouse:w1", "warehouse:w2"]);
  });
});

/** Chưa biết loại phạm vi của quyền nào (người sửa không đọc được listPermissions): luật chặt. */
const UNKNOWN = permissionKinds(undefined);

describe("canGrant: không biết loại quyền → mọi quyền của vai trò phải có ở toàn shop hoặc đúng phạm vi đó", () => {
  const warehouse = role("warehouse", "Kho", ["catalog.read", "inventory.read"]);
  const owner = role("owner", "Chủ", [
    "catalog.read",
    "inventory.read",
    "identity.users.manage",
    "platform.jobs.manage",
  ]);
  const manager = [g("identity.users.manage"), g("catalog.read"), g("inventory.read")];

  it("có đủ ở toàn shop → gán được ở mọi phạm vi", () => {
    expect(canGrant(warehouse, ALL_SCOPE, manager, UNKNOWN)).toBe(true);
    expect(canGrant(warehouse, W1, manager, UNKNOWN)).toBe(true);
  });
  it("thiếu một quyền → không gán được ở đâu", () => {
    expect(canGrant(owner, ALL_SCOPE, manager, UNKNOWN)).toBe(false);
    expect(canGrantSomewhere(owner, [ALL_SCOPE, W1], manager, UNKNOWN)).toBe(false);
  });
  it("có quyền ở kho w1 → chỉ gán được ở w1", () => {
    const atW1 = [g("catalog.read", "warehouse", "w1"), g("inventory.read", "warehouse", "w1")];
    expect(canGrant(warehouse, W1, atW1, UNKNOWN)).toBe(true);
    expect(canGrant(warehouse, W2, atW1, UNKNOWN)).toBe(false);
    expect(canGrant(warehouse, ALL_SCOPE, atW1, UNKNOWN)).toBe(false);
    expect(canGrantSomewhere(warehouse, [ALL_SCOPE, W1, W2], atW1, UNKNOWN)).toBe(true);
  });
  it("vai trò không có quyền nào luôn gán được", () => {
    expect(canGrant(role("empty", "Trống", []), ALL_SCOPE, [], UNKNOWN)).toBe(true);
  });
});

// E-06 (review độc lập M1): như identity.Can — quyền "none" thỏa ở grant bất kỳ; quyền "shop" chỉ ở toàn shop; quyền
// theo đích ở toàn shop hoặc đúng đích.
describe("canGrant theo loại phạm vi của quyền (listPermissions)", () => {
  const info = (key: string, scopeType: PermissionInfo["scopeType"]): PermissionInfo => ({
    key,
    scopeType,
    group: "g",
    label: key,
  });
  const kinds = permissionKinds([
    info("catalog.read", "none"),
    info("identity.users.manage", "shop"),
    info("platform.jobs.manage", "shop"),
    info("inventory.read", "warehouse"),
  ]);
  // Người sửa: quản lý nhân viên toàn shop, vai trò Kho chỉ ở kho w1.
  const actor = [
    g("identity.users.manage"),
    g("catalog.read", "warehouse", "w1"),
    g("inventory.read", "warehouse", "w1"),
  ];
  const catalogOnly = role("xem-sp", "Xem sản phẩm", ["catalog.read"]);

  it("quyền none có ở một grant bất kỳ → gán được ở mọi phạm vi (máy chủ cho)", () => {
    expect(canGrant(catalogOnly, ALL_SCOPE, actor, kinds)).toBe(true);
    expect(canGrant(catalogOnly, W2, actor, kinds)).toBe(true);
    // Không biết loại thì vẫn chặt như trước.
    expect(canGrant(catalogOnly, ALL_SCOPE, actor, UNKNOWN)).toBe(false);
  });
  it("quyền theo kho: chỉ ở kho người sửa có, hoặc mọi nơi khi có toàn shop", () => {
    const warehouse = role("warehouse", "Kho", ["catalog.read", "inventory.read"]);
    expect(canGrant(warehouse, W1, actor, kinds)).toBe(true);
    expect(canGrant(warehouse, W2, actor, kinds)).toBe(false);
    expect(canGrant(warehouse, ALL_SCOPE, actor, kinds)).toBe(false);
    expect(canGrantSomewhere(warehouse, [ALL_SCOPE, W1, W2], actor, kinds)).toBe(true);
  });
  it("quyền shop (quản trị): cần người sửa có ở toàn shop, gán ở phạm vi nào cũng vậy", () => {
    const admin = role("qt", "Quản trị", ["identity.users.manage"]);
    expect(canGrant(admin, W1, actor, kinds)).toBe(true);
    const jobs = role("jobs", "Việc nền", ["platform.jobs.manage"]);
    expect(canGrant(jobs, W1, [g("platform.jobs.manage", "warehouse", "w1")], kinds)).toBe(false);
  });
  it("người sửa không có quyền đó ở đâu cả → không gán được, kể cả quyền none", () => {
    const orders = role("don", "Đơn", ["order.read"]);
    expect(canGrant(orders, ALL_SCOPE, actor, permissionKinds([info("order.read", "none")]))).toBe(false);
  });
});

describe("sameGrant", () => {
  it("so vai trò và phạm vi", () => {
    const a = { roleKey: "sale", scopeType: "all" as const, scopeId: "" };
    expect(sameGrant(a, { ...a })).toBe(true);
    expect(sameGrant(a, { ...a, scopeType: "warehouse", scopeId: "w1" })).toBe(false);
  });
});

describe("roleHint", () => {
  it("vai trò mẫu có câu mô tả; vai trò tự tạo ghi số quyền", () => {
    expect(roleHint(role("manager", "Quản lý", ["a"]))).toBe(
      "Mọi quyền trừ quản lý nhân viên, vai trò và quyền hệ thống",
    );
    expect(roleHint(role("custom_x", "Kho phụ", ["a", "b", "c"], { customized: true }))).toBe("Tự tạo · 3 quyền");
  });
});

describe("warningText: cảnh báo Task 315", () => {
  it("câu cố định theo mã kèm vai trò · phạm vi; mã lạ dùng câu chung", () => {
    const roles = [role("manager", "Quản lý", [])];
    expect(
      warningText(
        {
          code: "admin_needs_shop_scope",
          message: "bỏ qua",
          roleKey: "manager",
          scopeType: "warehouse",
          scopeId: "w1",
          permissions: ["inventory.suppliers.manage"],
        },
        roles,
      ),
    ).toBe("Quản lý · Kho w1: quyền quản trị chỉ hiệu lực khi gán toàn shop, các quyền đó đang không dùng được");
  });
});

describe("thẻ Nhân viên (H11)", () => {
  const staff = [{ status: "active" }, { status: "invited" }, { status: "locked" }];
  it("Đang hoạt động gồm mọi người chưa khóa; Đã khóa chỉ người khóa; Tất cả đủ", () => {
    expect(staff.filter((m) => inStaffTab(m, "active"))).toHaveLength(2);
    expect(staff.filter((m) => inStaffTab(m, "locked"))).toHaveLength(1);
    expect(staff.filter((m) => inStaffTab(m, "all"))).toHaveLength(3);
  });
  it("số trên từng thẻ; danh sách rỗng ra 0; isStaffTab loại giá trị lạ", () => {
    expect(staffTabCounts(staff)).toEqual({ active: 2, locked: 1, all: 3 });
    expect(staffTabCounts([])).toEqual({ active: 0, locked: 0, all: 0 });
    expect(isStaffTab("locked")).toBe(true);
    expect(isStaffTab("xyz")).toBe(false);
  });
});
