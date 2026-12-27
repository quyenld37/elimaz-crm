// Phần màn Nhân viên mà máy chủ CHƯA có (plan docs/plan/ky-thuat/phan-quyen-may-chu.md). Phần đã có dùng client sinh.
// - PQ-8: tạo tài khoản bằng tên đăng nhập, đặt lại mật khẩu (màn khóa hai mục này khi getMe chưa có isOwner).
// - PQ-5: giới hạn xem đơn (máy chủ trả 404 thì tab ghi chưa dùng được).
// getMe.roleKey (PQ-8) đọc ở shared/khung/perms.ts.
import type { StaffMember } from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

export interface NewStaff {
  username: string;
  password: string;
  displayName: string;
  roleKey: string;
  warehouseIds: string[] | null;
}

const json = (key: string) => ({ "Content-Type": "application/json", "Idempotency-Key": key });

export const createStaffAccount = (key: string, body: NewStaff) =>
  unwrap(client.post<{ 201: StaffMember }>({ url: "/api/v1/identity/users", body, headers: json(key) }));

export const resetStaffPassword = (key: string, id: string, password: string) =>
  unwrap(
    client.put<{ 200: StaffMember }>({
      url: "/api/v1/identity/staff/{id}/password",
      path: { id },
      body: { password },
      headers: json(key),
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
