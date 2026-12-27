import { describe, expect, it } from "vitest";
import { nhanVienGia } from "./fakeNhanVien.ts";
import { phanQuyenGia } from "./fakeMatrix.ts";
import { ACCOUNT_STAFF } from "./quyenGia.ts";
import { accountPerms, forAccount, type Account } from "./taiKhoanGia.ts";

const PRINT = "don-hang/quan-ly-don-hang/in-nhan-don-hang";
const call = (method: string, id: string, body = {}, account: Account = "chu", query = "") =>
  nhanVienGia(method, new URL(`http://gia/api/v1/identity/staff/${id}/permissions${query}`), body, undefined, account);
const read = (id: string) => call("GET", id)?.body as { own: string[] | null; role: string[]; version: number };

describe("API giả quyền riêng", () => {
  const kho = ACCOUNT_STAFF.thukho;
  it("Thủ kho chỉ tích In nhãn: chỉ còn quyền in; về mặc định thì lại theo nhóm", () => {
    const before = accountPerms("thukho", []);
    expect(read(kho).own).toBeNull();
    expect(call("PUT", kho, { ticked: [PRINT], version: 99 })).toMatchObject({ status: 409 });
    expect(call("PUT", kho, { ticked: [PRINT], version: read(kho).version })?.status).toBe(200);
    expect(accountPerms("thukho", [])).toEqual(["realtime.subscribe", "fulfillment.print"]);
    expect(call("PUT", kho, { ticked: [], version: read(kho).version })?.status).toBe(200);
    expect(accountPerms("thukho", [])).toEqual(["realtime.subscribe"]);
    expect(call("DELETE", kho, {}, "chu", `?version=${String(read(kho).version)}`)?.status).toBe(200);
    expect(accountPerms("thukho", [])).toEqual(before);
  });
  it("không sửa tài khoản chủ, chính mình; không bật được dòng mình không có", () => {
    expect(call("PUT", ACCOUNT_STAFF.chu, { ticked: [], version: 1 }, "giamdoc")).toMatchObject({ status: 403 });
    const manage = phanQuyenGia("GET", new URL("http://gia/api/v1/identity/permission-matrix"), {}, undefined, "chu")
      ?.body as {
      rows: { id: string; name: string }[];
      roles: { key: string; version: number }[];
    };
    const row = manage.rows.find((r) => r.name === "Phân quyền nhân viên")?.id ?? "";
    const version = manage.roles.find((r) => r.key === "director")?.version ?? 0;
    phanQuyenGia(
      "PUT",
      new URL(`http://gia/api/v1/identity/roles/director/functions/${encodeURIComponent(row)}`),
      { on: true, version },
      undefined,
      "chu",
    );
    expect(call("PUT", ACCOUNT_STAFF.giamdoc, { ticked: [], version: 1 }, "giamdoc")).toMatchObject({
      status: 403,
      body: { error: "cannot_modify_self" },
    });
    const confirm = manage.rows.find((r) => r.name === "Xác nhận đơn hàng")?.id ?? "";
    expect(call("PUT", kho, { ticked: [confirm], version: read(kho).version }, "giamdoc")).toMatchObject({
      status: 403,
      body: { error: "grant_exceeds_actor" },
    });
  });
  it("getMe trả đúng người của tài khoản đang xem", () => {
    expect(forAccount("thukho", "/api/v1/me", { grants: [] })).toHaveProperty("userId", kho);
  });
});
