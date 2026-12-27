import { describe, expect, it } from "vitest";
import { dangNhapGia, phienHet } from "./fakeDangNhap.ts";
import { MAT_KHAU_THU } from "./matKhauThu.ts";

const login = (username: string, password: string, now = 0) =>
  dangNhapGia("POST", "/api/v1/auth/login", { username, password }, undefined, now);

describe("đăng nhập giả", () => {
  it("đúng: ghi cookie phiên và tài khoản; không phân biệt hoa thường", () => {
    const r = login("Kho.Thu", MAT_KHAU_THU);
    expect(r?.status).toBe(204);
    expect(r?.cookies?.join(";")).toContain("crm_gia_as=thukho");
    expect(r?.cookies?.join(";")).toContain("crm_gia_phien=in");
    expect(JSON.stringify(r)).not.toContain(MAT_KHAU_THU);
  });
  it("sai mật khẩu, tên lạ, bị khóa sau 5 lần sai: cùng một thân; 20 lần sai thì 429, qua 10 phút thì thử lại được", () => {
    const wrong = login("ban.mau", "sai-hoan-toan-123");
    expect(wrong?.status).toBe(401);
    expect(login("khong-co", MAT_KHAU_THU)).toEqual(wrong);
    for (let i = 0; i < 4; i++) login("ban.mau", "sai-hoan-toan-123");
    expect(login("ban.mau", MAT_KHAU_THU)).toEqual(wrong);
    for (let i = 0; i < 20; i++) login("la", "sai-hoan-toan-123");
    expect(login("giam.doc", MAT_KHAU_THU)?.status).toBe(429);
    expect(login("giam.doc", MAT_KHAU_THU, 11 * 60_000)?.status).toBe(204);
  });
  it("cookie phien=out là hết phiên; đăng xuất ghi cookie đó", () => {
    expect(phienHet("a=1; crm_gia_phien=out")).toBe(true);
    expect(phienHet(undefined)).toBe(false);
    expect(dangNhapGia("POST", "/api/v1/auth/logout", {}, undefined)?.cookies?.join()).toContain("crm_gia_phien=out");
  });
  it("đổi mật khẩu: cần mật khẩu hiện tại, mật khẩu yếu bị từ chối, đổi xong đăng nhập bằng mật khẩu mới", () => {
    const later = 30 * 60_000;
    const change = (current: string, next: string) =>
      dangNhapGia("PUT", "/api/v1/me/password", { current, next }, "crm_gia_as=chu", later);
    expect(change("sai-hoan-toan-123", "moi-du-dai-2026-a")?.body).toMatchObject({ error: "wrong_password" });
    expect(change(MAT_KHAU_THU, "ngan")?.body).toMatchObject({ error: "password_policy" });
    expect(change(MAT_KHAU_THU, "moi-du-dai-2026-a")?.status).toBe(204);
    expect(login("chushop", MAT_KHAU_THU, later)?.status).toBe(401);
    expect(login("chushop", "moi-du-dai-2026-a", later)?.status).toBe(204);
  });
  it("sửa thông tin: tên bắt buộc, lưu rồi đọc lại được", () => {
    const put = (body: Record<string, unknown>) => dangNhapGia("PUT", "/api/v1/me/account", body, "crm_gia_as=thukho");
    expect(put({ displayName: " ", email: "", phone: "" })?.status).toBe(422);
    expect(put({ displayName: "Tên Mới Thử", email: "thu@vidu.test", phone: "0900000009" })?.status).toBe(200);
    expect(dangNhapGia("GET", "/api/v1/me/account", {}, "crm_gia_as=thukho")?.body).toEqual({
      username: "kho.thu",
      displayName: "Tên Mới Thử",
      email: "thu@vidu.test",
      phone: "0900000009",
    });
  });
});
