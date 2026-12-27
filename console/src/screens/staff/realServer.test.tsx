// @vitest-environment jsdom
// Trên máy chủ thật hôm nay (chưa có PQ-5, PQ-8): getMe chưa có isOwner, roleKey; view-limits trả 404.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PermissionMatrix, StaffMember } from "../../api";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { StaffPage } from "./StaffPage";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const member: StaffMember = {
  id: "u1",
  email: "kho@vd.test",
  displayName: "Người Kho",
  status: "active",
  version: 1,
  createdAt: "2026-12-24T08:00:00+07:00",
  grants: [],
  roleKey: "stock_keeper",
  warehouseIds: null,
  hasOwnPermissions: false,
  isOwner: false,
};
const column = { key: "cs", name: "CSKH", version: 1, ticked: [] as string[], hasColumn: true };
const matrix: PermissionMatrix = {
  rows: [{ id: "r", parentId: null, level: 3, name: "Dòng", state: "ready" }],
  roles: [column],
};

function open(tab: string, permissions: string[], answer: (path: string, req: Request) => Response | undefined) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const path = new URL(req.url, "http://x").pathname.replace("/api/v1", "");
      if (path === "/me") {
        return Promise.resolve(
          meReply(permissions.map((permission) => ({ permission, scope: { type: "all", id: "" } }))),
        );
      }
      calls.push(`${req.method} ${path}`);
      return Promise.resolve(answer(path, req) ?? reply({ error: "not_found", request_id: "t" }, 404));
    }),
  );
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
  renderScreens([], `/nhan-vien?tab=${tab}`, [{ path: "/nhan-vien", element: <StaffPage /> }]);
  return calls;
}

it("tab Nhân viên đọc API thật; chưa có PQ-8 thì Thêm nhân viên, Đặt lại mật khẩu khóa", async () => {
  const lists: Record<string, unknown> = {
    "/identity/users": [member],
    "/identity/roles": [],
    "/inventory/warehouses": [],
  };
  open("nhan-vien", ["identity.users.manage"], (path) => (path in lists ? reply(lists[path]) : undefined));
  fireEvent.keyDown(await screen.findByRole("button", { name: "Thao tác với Người Kho" }), { key: "Enter" });
  expect(screen.getByRole("menuitem", { name: /Đặt lại mật khẩu/ }).getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByRole("menuitem", { name: /Sửa/ }).getAttribute("aria-disabled")).toBeNull();
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  fireEvent.keyDown(screen.getByRole("button", { name: /Thêm mới/ }), { key: "Enter" });
  expect(screen.getByRole("menuitem", { name: /Thêm nhân viên/ }).getAttribute("aria-disabled")).toBe("true");
});

it("chỉ có quyền phân quyền: tab Phân quyền đọc danh sách rút gọn, không đọc danh sách có email", async () => {
  const calls = open("phan-quyen", ["identity.roles.manage"], (path) => {
    if (path === "/identity/permission-matrix") return reply(matrix);
    if (path === "/identity/users/basic") return reply([]);
    return undefined;
  });
  await screen.findByText("Bạn chưa chọn nhân viên");
  expect(calls).toContain("GET /identity/users/basic");
  expect(calls).not.toContain("GET /identity/users");
});

it("chưa có PQ-5 (404): tab Phân quyền xem dữ liệu ghi chưa dùng được, không báo lỗi", async () => {
  open("xem-du-lieu", ["identity.view_limits.manage"], () => undefined);
  await screen.findByText("Phần này chưa dùng được");
  expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();
});

it("tích lệch version: lấy cột kèm trong 409, không tải lại cả bảng", async () => {
  const calls = open("phan-quyen-nhom", ["identity.roles.manage"], (path, req) => {
    if (req.method === "PUT") {
      return reply({ error: "version_conflict", request_id: "t", role: { ...column, version: 5, ticked: ["r"] } }, 409);
    }
    if (path === "/identity/permission-matrix") return reply(matrix);
    return path === "/identity/users/basic" ? reply([]) : undefined;
  });
  const box = await screen.findByRole("checkbox", { name: "CSKH: Dòng" });
  fireEvent.click(box);
  await waitFor(() => {
    expect(calls.filter((c) => c.startsWith("PUT"))).toHaveLength(1);
    expect(box).toHaveProperty("checked", true);
    expect(box).toHaveProperty("disabled", false);
  });
  expect(calls.filter((c) => c === "GET /identity/permission-matrix")).toHaveLength(1);
});
