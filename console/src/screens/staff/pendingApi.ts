// API màn Nhân viên mà hợp đồng chưa có (plan docs/plan/ky-thuat/phan-quyen-may-chu.md, PQ-3 và PQ-8); bỏ tệp này khi
// client sinh lại. Khóa, Mở khóa, vai trò, kho đã có trong client sinh.
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

export interface StaffRow {
  id: string;
  displayName: string;
  username: string;
  /** null: chưa xếp nhóm (người chuyển từ mô hình vai trò cũ). */
  roleKey: string | null;
  /** null: mọi kho. */
  warehouseIds: string[] | null;
  hasOwnPermissions: boolean;
  isOwner: boolean;
  status: "active" | "locked";
  version: number;
}

export interface NewStaff {
  username: string;
  password: string;
  displayName: string;
  roleKey: string;
  warehouseIds: string[] | null;
}

export interface StaffAccess {
  roleKey: string;
  warehouseIds: string[] | null;
  version: number;
}

const json = (key: string) => ({ "Content-Type": "application/json", "Idempotency-Key": key });

export const listStaffRows = () => unwrap(client.get<{ 200: StaffRow[] }>({ url: "/api/v1/identity/staff" }));

export const createStaffAccount = (key: string, body: NewStaff) =>
  unwrap(client.post<{ 201: StaffRow }>({ url: "/api/v1/identity/users", body, headers: json(key) }));

export const setStaffAccess = (key: string, id: string, body: StaffAccess) =>
  unwrap(
    client.put<{ 200: StaffRow }>({
      url: "/api/v1/identity/staff/{id}/access",
      path: { id },
      body,
      headers: json(key),
    }),
  );

export const resetStaffPassword = (key: string, id: string, password: string) =>
  unwrap(
    client.put<{ 200: StaffRow }>({
      url: "/api/v1/identity/staff/{id}/password",
      path: { id },
      body: { password },
      headers: json(key),
    }),
  );

/** Bảng Phân quyền nhóm (PQ-4). */
export type RowState = "ready" | "waiting" | "locked";
export interface FnRow {
  id: string;
  parentId: string | null;
  /** 1: module, 2: nhóm chức năng, 3: chức năng (chỉ cấp này có ô tích). */
  level: 1 | 2 | 3;
  name: string;
  state: RowState;
}
export interface RoleColumn {
  key: string;
  name: string;
  version: number;
  ticked: string[];
  hasColumn: boolean;
}
export interface PermissionMatrix {
  rows: FnRow[];
  roles: RoleColumn[];
}

export const getPermissionMatrix = () =>
  unwrap(client.get<{ 200: PermissionMatrix }>({ url: "/api/v1/identity/permission-matrix" }));

export const setRoleFunction = (key: string, roleKey: string, rowId: string, body: { on: boolean; version: number }) =>
  unwrap(
    client.put<{ 200: RoleColumn }>({
      url: "/api/v1/identity/roles/{key}/functions/{rowId}",
      path: { key: roleKey, rowId },
      body,
      headers: json(key),
    }),
  );

export const resetPermissionMatrix = (key: string) =>
  unwrap(
    client.post<{ 200: PermissionMatrix }>({
      url: "/api/v1/identity/permission-matrix/reset",
      headers: { "Idempotency-Key": key },
    }),
  );

/** Quyền riêng một người (PQ-4). own null: đang theo nhóm; role: các dòng của nhóm; version là của người đó. */
export interface StaffPermissions {
  own: string[] | null;
  role: string[];
  version: number;
}

const ownUrl = "/api/v1/identity/staff/{id}/permissions";

export const getStaffPermissions = (id: string) =>
  unwrap(client.get<{ 200: StaffPermissions }>({ url: ownUrl, path: { id } }));

export const setStaffPermissions = (key: string, id: string, body: { ticked: string[]; version: number }) =>
  unwrap(client.put<{ 200: StaffPermissions }>({ url: ownUrl, path: { id }, body, headers: json(key) }));

export const clearStaffPermissions = (key: string, id: string, version: number) =>
  unwrap(
    client.delete<{ 200: StaffPermissions }>({
      url: ownUrl,
      path: { id },
      query: { version },
      headers: { "Idempotency-Key": key },
    }),
  );

/** Giới hạn xem đơn (PQ-5). Số ngày null: không giới hạn ngày. */
export interface ViewLimits {
  ownOrders: boolean;
  ownOrdersDays: number | null;
  byRole: Record<string, { on: boolean; days: number | null }>;
  salesAssignedOnly: boolean;
  openOtherOrders: boolean;
  version: number;
}

const viewUrl = "/api/v1/identity/view-limits";

export const getViewLimits = () => unwrap(client.get<{ 200: ViewLimits }>({ url: viewUrl }));

export const putViewLimits = (key: string, body: ViewLimits) =>
  unwrap(client.put<{ 200: ViewLimits }>({ url: viewUrl, body, headers: json(key) }));
