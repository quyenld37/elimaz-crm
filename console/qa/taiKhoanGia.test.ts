import { describe, expect, it } from "vitest";
import { accountFromCookie, accountPerms, forAccount } from "./taiKhoanGia.ts";

describe("tài khoản giả", () => {
  it("đọc tài khoản từ cookie, không có hay sai thì là chủ shop", () => {
    expect(accountFromCookie("a=1; crm_gia_as=thukho")).toBe("thukho");
    expect(accountFromCookie(undefined)).toBe("chu");
    expect(accountFromCookie("crm_gia_as=la")).toBe("chu");
  });
  it("Thủ kho không có xác nhận, gửi hãng, copy, xóa, in, xem SĐT", () => {
    for (const p of ["order.confirm", "fulfillment.ship", "order.copy", "order.delete", "fulfillment.print"]) {
      expect(accountPerms("thukho", [p])).not.toContain(p);
    }
    expect(accountPerms("thukho", [])).not.toContain("customer.phone.read");
  });
  it("getMe giả: chỉ chủ shop có isOwner", () => {
    const me = { grants: [] };
    expect(forAccount("chu", "/api/v1/me", me)).toHaveProperty("isOwner", true);
    for (const a of ["giamdoc", "thukho", "rieng"] as const) {
      expect(forAccount(a, "/api/v1/me", me)).toHaveProperty("isOwner", false);
    }
  });
  it("thiếu quyền xem SĐT thì đơn trả về số che; chủ shop thấy đủ", () => {
    const body = { items: [{ shipPhone: "0900001234", shipAddress: { phone: "0900001234" }, phones: ["0900001234"] }] };
    expect(forAccount("thukho", "/api/v1/orders", body)).toEqual({
      items: [{ shipPhone: "******1234", shipAddress: { phone: "******1234" }, phones: ["******1234"] }],
    });
    expect(forAccount("chu", "/api/v1/orders", body)).toBe(body);
  });
});
