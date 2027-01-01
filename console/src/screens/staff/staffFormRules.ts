// Luật của form và bảng Nhân viên. Máy chủ kiểm lại mọi điều (docs/plan/ky-thuat/phan-quyen-may-chu.md, PQ-3, PQ-7,
// PQ-8); ở đây chỉ để báo đỏ đúng ô và không gửi thứ chắc chắn bị từ chối.
import type { CreateStaffRequest, SetStaffAccessRequest, StaffMember } from "../../api";
import { ApiError } from "../../app/errors";
import { TEXT_WEAK_PASSWORD, validatePassword } from "../../shared/passwordRules";

export interface StaffDraft {
  roleKey: string;
  warehouseIds: string[];
  username: string;
  password: string;
  displayName: string;
}

export const EMPTY_STAFF: StaffDraft = { roleKey: "", warehouseIds: [], username: "", password: "", displayName: "" };

export type StaffErrors = Partial<Record<"roleKey" | "username" | "password" | "displayName", string>>;

const USERNAME = /^[a-z0-9._-]{3,50}$/iu;

export function validateNew(d: StaffDraft): StaffErrors {
  const username = d.username.trim();
  const password = validatePassword(d.password, username);
  return {
    ...(d.roleKey === "" ? { roleKey: "Chọn nhóm quyền" } : {}),
    ...(username === ""
      ? { username: "Nhập tên đăng nhập" }
      : USERNAME.test(username)
        ? {}
        : { username: "3 đến 50 ký tự: chữ không dấu, số, dấu . _ -, không có khoảng trắng" }),
    ...(password === undefined ? {} : { password }),
    ...(d.displayName.trim() === "" ? { displayName: "Nhập tên đầy đủ" } : {}),
  };
}

/** Không chọn kho nào là làm mọi kho: gửi null, không gửi mảng rỗng. */
const warehousesOf = (d: StaffDraft) => (d.warehouseIds.length === 0 ? null : d.warehouseIds);

/** Thân tạo tài khoản bằng tên đăng nhập: đủ bốn ô mà hợp đồng để tùy chọn cho thân cũ. */
export type NewStaff = Required<
  Pick<CreateStaffRequest, "username" | "password" | "displayName" | "roleKey" | "warehouseIds">
>;

/** Cái tên để nhận ra tài khoản: tên đăng nhập, chưa có thì email. */
/** Vì sao mục Thêm nhân viên, Đặt lại mật khẩu khóa ở chế độ đăng nhập access. */
export const TEXT_NEEDS_PASSWORD_LOGIN = "Dùng khi đăng nhập bằng mật khẩu";

export const loginName = (r: StaffMember) => r.username ?? r.email;

export function buildCreate(d: StaffDraft): NewStaff {
  return {
    username: d.username.trim(),
    password: d.password,
    displayName: d.displayName.trim(),
    roleKey: d.roleKey,
    warehouseIds: warehousesOf(d),
  };
}

export const buildAccess = (d: StaffDraft, version: number): SetStaffAccessRequest => ({
  roleKey: d.roleKey,
  warehouseIds: warehousesOf(d),
  version,
});

/** Đổi nhóm thì máy chủ xóa quyền riêng: phải hỏi lại trước. Chỉ đổi kho thì quyền riêng còn nguyên. */
export const dropsOwn = (row: StaffMember, roleKey: string) => row.hasOwnPermissions && roleKey !== row.roleKey;

/** Sửa nhóm, khóa, đặt lại mật khẩu: không với tài khoản chủ, không với chính mình. */
export const canManage = (row: StaffMember, meId: string) => !row.isOwner && row.id !== meId;

export function serverError(e: unknown): { field: "username" | "password"; text: string } | null {
  if (!(e instanceof ApiError)) return null;
  if (e.code === "username_taken") return { field: "username", text: "Tên đăng nhập này đã có" };
  if (e.code === "password_policy") return { field: "password", text: TEXT_WEAK_PASSWORD };
  return null;
}

/** Giá trị lọc "Chưa xếp nhóm" trên đường link. */
export const NO_ROLE = "none";

export interface StaffFilter {
  warehouse: string;
  /** Khóa nhóm, hay NO_ROLE. */
  role: string;
  status: string;
  text: string;
}

export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase();

export function filterStaff(rows: readonly StaffMember[], f: StaffFilter): StaffMember[] {
  const text = fold(f.text.trim());
  return rows.filter(
    (r) =>
      (f.warehouse === "" || r.warehouseIds === null || r.warehouseIds.includes(f.warehouse)) &&
      (f.role === "" || (r.roleKey ?? NO_ROLE) === f.role) &&
      (f.status === "" || r.status === f.status) &&
      (text === "" || fold(`${r.displayName} ${r.username ?? ""} ${r.email}`).includes(text)),
  );
}

/** Tham số trên đường link mở form thêm, sửa nhân viên. */
export const STAFF_OPENERS = ["sua"];
