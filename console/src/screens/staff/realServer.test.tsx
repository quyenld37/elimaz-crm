// @vitest-environment jsdom
// Tab Nhân viên với đúng dạng trả lời của máy chủ: chế độ đăng nhập (getMe.authMode), quyền thiếu, lỗi.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Me, PermissionMatrix, StaffMember } from "../../api";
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

function open(
  tab: string,
  permissions: string[],
  answer: (path: string, req: Request) => Response | undefined,
  me: Partial<Me> = {},
) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const path = new URL(req.url, "http://x").pathname.replace("/api/v1", "");
      if (path === "/me") {
        return Promise.resolve(
          meReply(
            permissions.map((permission) => ({ permission, scope: { type: "all", id: "" } })),
            me,
          ),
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

const lists = (rows: StaffMember[]): Record<string, unknown> => ({
  "/identity/users": rows,
  "/identity/roles": [{ key: "stock_keeper", name: "Thủ kho", status: "active" }],
  "/inventory/warehouses": [],
});
const answerLists =
  (rows: StaffMember[] = [member]) =>
  (path: string) => {
    const found = lists(rows)[path];
    return found === undefined ? undefined : reply(found);
  };
const openRowMenu = async () => {
  fireEvent.keyDown(await screen.findByRole("button", { name: "Thao tác với Người Kho" }), { key: "Enter" });
};
const locked = (name: RegExp) => screen.getByRole("menuitem", { name }).getAttribute("aria-disabled") === "true";
const PASSWORD: Partial<Me> = { authMode: "password" };

it.each([
  ["access (getMe không có authMode)", {}, true],
  ["password", PASSWORD, false],
])("chế độ %s: khóa Thêm nhân viên, Đặt lại mật khẩu = %s", async (_, me, expected) => {
  open("nhan-vien", ["identity.users.manage", "inventory.read"], answerLists(), me);
  await openRowMenu();
  expect(locked(/Đặt lại mật khẩu/u)).toBe(expected);
  expect(locked(/Sửa/u)).toBe(false);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  fireEvent.keyDown(screen.getByRole("button", { name: /Thêm mới/u }), { key: "Enter" });
  expect(locked(/Thêm nhân viên/u)).toBe(expected);
  expect(screen.queryByText("Dùng khi đăng nhập bằng mật khẩu") !== null).toBe(expected);
});

it("chế độ access: ?sua=moi không mở form tạo tài khoản", async () => {
  open("nhan-vien&sua=moi", ["identity.users.manage", "inventory.read"], answerLists());
  await screen.findByText("kho@vd.test");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("cột Tên đăng nhập hiện username; chưa có thì gạch khi đăng nhập bằng mật khẩu", async () => {
  const rows = [
    { ...member, username: "kho.thu" },
    { ...member, id: "u2", displayName: "Người Cũ", email: "cu@vd.test" },
  ];
  open("nhan-vien", ["identity.users.manage", "inventory.read"], answerLists(rows), PASSWORD);
  expect(await screen.findByText("kho.thu")).toBeTruthy();
  expect(screen.getByText("—")).toBeTruthy();
  expect(screen.queryByText("cu@vd.test")).toBeNull();
});

it("thiếu inventory.read: không hỏi danh sách kho, bảng vẫn hiện số kho", async () => {
  const calls = open("nhan-vien", ["identity.users.manage"], answerLists([{ ...member, warehouseIds: ["w1", "w2"] }]));
  expect(await screen.findByText("2 kho")).toBeTruthy();
  expect(calls).not.toContain("GET /inventory/warehouses");
  await openRowMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: /Sửa/u }));
  expect(await screen.findByText(/Bạn chưa được cấp quyền xem danh sách kho. Kho đã giao giữ nguyên/u)).toBeTruthy();
  expect(screen.queryByText(/Không chọn kho nào/u)).toBeNull();
});

it("đặt lại mật khẩu: máy chủ báo username_missing thì nói đúng câu", async () => {
  const calls = open(
    "nhan-vien",
    ["identity.users.manage", "inventory.read"],
    (path, req) =>
      req.method === "PUT" ? reply({ error: "username_missing", request_id: "t" }, 409) : answerLists()(path),
    PASSWORD,
  );
  await openRowMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: /Đặt lại mật khẩu/u }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Mật khẩu mới *"), { target: { value: "mat khau rat dai 2712" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Đặt lại" }));
  expect(await within(dialog).findByText("Người này chưa có tên đăng nhập nên chưa đặt mật khẩu được")).toBeTruthy();
  expect(calls).toContain("PUT /identity/staff/u1/password");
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
