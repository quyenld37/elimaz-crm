import { describe, expect, it } from "vitest";
import { phanQuyenGia } from "./fakeMatrix.ts";
import { accountPerms, type Account } from "./taiKhoanGia.ts";

const ROW = "don-hang/quan-ly-don-hang/in-nhan-don-hang";
const call = (method: string, path: string, body: Record<string, unknown> = {}, account: Account = "chu") =>
  phanQuyenGia(method, new URL(`http://gia/api/v1/identity${path}`), body, undefined, account);
const put = (role: string, row: string, on: boolean, version: number, account: Account = "chu") =>
  call("PUT", `/roles/${role}/functions/${encodeURIComponent(row)}`, { on, version }, account);

describe("API giả bảng tích", () => {
  it("tích cho Thủ kho thì tài khoản Thủ kho có quyền; khởi tạo mặc định thì mất", () => {
    expect(accountPerms("thukho", [])).not.toContain("fulfillment.print");
    expect(put("stock_keeper", ROW, true, 1)).toMatchObject({ status: 200, body: { version: 2 } });
    expect(accountPerms("thukho", [])).toContain("fulfillment.print");
    expect(call("POST", "/permission-matrix/reset")?.status).toBe(200);
    expect(accountPerms("thukho", [])).not.toContain("fulfillment.print");
  });
  it("lệch version 409; dòng khóa 422; không quản lý quyền 403; cấp quá quyền mình 403", () => {
    expect(put("stock_keeper", ROW, true, 99)).toMatchObject({ status: 409 });
    expect(put("stock_keeper", "crm/live/live/van-hanh-phien-live", true, 1)).toMatchObject({
      status: 422,
      body: { error: "function_locked" },
    });
    expect(call("GET", "/permission-matrix", {}, "thukho")?.status).toBe(403);
    const version = (role: string) => {
      const body = call("GET", "/permission-matrix")?.body as { roles: { key: string; version: number }[] };
      return body.roles.find((r) => r.key === role)?.version ?? 0;
    };
    const rows = call("GET", "/permission-matrix")?.body as { rows: { id: string; name: string }[] };
    const manage = rows.rows.find((r) => r.name === "Phân quyền nhân viên")?.id ?? "";
    expect(put("director", manage, true, version("director"))?.status).toBe(200);
    const confirm = rows.rows.find((r) => r.name === "Xác nhận đơn hàng")?.id ?? "";
    expect(put("cs", confirm, true, version("cs"), "giamdoc")).toMatchObject({
      status: 403,
      body: { error: "grant_exceeds_actor" },
    });
    call("POST", "/permission-matrix/reset");
  });
});
