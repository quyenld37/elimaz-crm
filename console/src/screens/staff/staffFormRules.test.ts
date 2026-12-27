import { expect, it } from "vitest";
import type { StaffMember } from "../../api";
import { ApiError } from "../../app/errors";
import {
  EMPTY_STAFF,
  buildAccess,
  buildCreate,
  canManage,
  dropsOwn,
  filterStaff,
  serverError,
  validateNew,
  type StaffDraft,
} from "./staffFormRules";
import { validatePassword } from "../../shared/passwordRules";

const draft: StaffDraft = {
  roleKey: "stock_keeper",
  warehouseIds: [],
  username: "nv.mau",
  password: "mat-khau-thu-12",
  displayName: "Nhân Viên Mẫu",
};

const row: StaffMember = {
  id: "u1",
  displayName: "Đặng Thị Thử",
  email: "thu.dang@vd.test",
  createdAt: "2026-12-24T08:00:00+07:00",
  grants: [],
  roleKey: "stock_keeper",
  warehouseIds: ["k1"],
  hasOwnPermissions: true,
  isOwner: false,
  status: "active",
  version: 3,
};

it("thiếu nhóm, tên đăng nhập, mật khẩu, tên đầy đủ thì lỗi đúng ô", () => {
  expect(validateNew(EMPTY_STAFF)).toEqual({
    roleKey: "Chọn nhóm quyền",
    username: "Nhập tên đăng nhập",
    password: "Nhập mật khẩu",
    displayName: "Nhập tên đầy đủ",
  });
  expect(validateNew({ ...draft, displayName: "   " })).toEqual({ displayName: "Nhập tên đầy đủ" });
  expect(validateNew(draft)).toEqual({});
});

it("tên đăng nhập có dấu, khoảng trắng, quá ngắn thì lỗi", () => {
  for (const username of ["thủkho", "thu kho", "ab", "a".repeat(51)]) {
    expect(validateNew({ ...draft, username }).username).toBeDefined();
  }
  expect(validateNew({ ...draft, username: "Kho_1.a-b" })).toEqual({});
});

it("mật khẩu 11 ký tự, quá dài, chứa tên đăng nhập thì lỗi", () => {
  expect(validatePassword("x".repeat(11), "nv")).toBe("Mật khẩu cần ít nhất 12 ký tự");
  expect(validatePassword("x".repeat(12), "nv.mau")).toBeUndefined();
  expect(validatePassword("x".repeat(129), "nv.mau")).toBe("Mật khẩu tối đa 128 ký tự");
  expect(validatePassword("abc-NV.Mau-12345", "nv.mau")).toBe("Mật khẩu không được chứa tên đăng nhập");
});

it("không chọn kho thì warehouseIds là null, không phải mảng rỗng", () => {
  expect(buildCreate(draft).warehouseIds).toBeNull();
  expect(buildCreate({ ...draft, warehouseIds: ["k1"] }).warehouseIds).toEqual(["k1"]);
  expect(buildAccess(draft, 3)).toEqual({ roleKey: "stock_keeper", warehouseIds: null, version: 3 });
});

it("tạo mới gửi đúng ô, bỏ khoảng trắng thừa ở tên, giữ nguyên mật khẩu", () => {
  expect(buildCreate({ ...draft, username: " nv.mau ", displayName: " Mẫu ", password: " mật khẩu có cách " })).toEqual(
    {
      username: "nv.mau",
      displayName: "Mẫu",
      password: " mật khẩu có cách ",
      roleKey: "stock_keeper",
      warehouseIds: null,
    },
  );
});

it("chỉ đổi nhóm của người có quyền riêng mới hỏi lại; đổi kho thì không", () => {
  expect(dropsOwn(row, "sales")).toBe(true);
  expect(dropsOwn(row, "stock_keeper")).toBe(false);
  expect(dropsOwn({ ...row, hasOwnPermissions: false }, "sales")).toBe(false);
});

it("không sửa tài khoản chủ và chính mình", () => {
  expect(canManage(row, "u2")).toBe(true);
  expect(canManage(row, "u1")).toBe(false);
  expect(canManage({ ...row, isOwner: true }, "u2")).toBe(false);
});

it("lỗi máy chủ vào đúng ô", () => {
  const api = (status: number, code: string) => new ApiError({ status, code, details: {} });
  expect(serverError(api(409, "username_taken"))).toEqual({ field: "username", text: "Tên đăng nhập này đã có" });
  expect(serverError(api(422, "password_policy"))?.field).toBe("password");
  expect(serverError(api(500, "internal"))).toBeNull();
});

it("lọc theo kho, nhóm, khóa, chữ không dấu", () => {
  const all: StaffMember[] = [
    row,
    { ...row, id: "u2", displayName: "Lê Văn Mẫu", email: "mau.le@vd.test", roleKey: null, warehouseIds: null },
    { ...row, id: "u3", roleKey: "sales", warehouseIds: ["k2"], status: "locked" },
  ];
  const ids = (f: Partial<Parameters<typeof filterStaff>[1]>) =>
    filterStaff(all, { warehouse: "", role: "", status: "", text: "", ...f }).map((r) => r.id);
  expect(ids({})).toEqual(["u1", "u2", "u3"]);
  // Người làm mọi kho (null) thuộc mọi kho.
  expect(ids({ warehouse: "k1" })).toEqual(["u1", "u2"]);
  expect(ids({ role: "sales" })).toEqual(["u3"]);
  expect(ids({ role: "none" })).toEqual(["u2"]);
  expect(ids({ status: "locked" })).toEqual(["u3"]);
  expect(ids({ text: "dang thi" })).toEqual(["u1", "u3"]);
  expect(ids({ text: "MAU.LE" })).toEqual(["u2"]);
});
