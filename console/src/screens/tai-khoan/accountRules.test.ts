import { describe, expect, it } from "vitest";
import { ApiError } from "../../app/errors";
import { NO_PASSWORDS, passwordErrors, profileErrors, serverErrors } from "./accountRules";

describe("đổi mật khẩu", () => {
  it("cần mật khẩu hiện tại, đủ luật, nhập lại phải giống", () => {
    expect(passwordErrors(NO_PASSWORDS, "kho.thu")).toEqual({
      current: "Nhập mật khẩu hiện tại",
      next: "Nhập mật khẩu",
    });
    expect(passwordErrors({ current: "a", next: "ngan", again: "ngan" }, "kho.thu").next).toBe(
      "Mật khẩu cần ít nhất 12 ký tự",
    );
    expect(passwordErrors({ current: "a", next: "du-dai-12345678", again: "khac" }, "kho.thu")).toEqual({
      again: "Hai mật khẩu chưa giống nhau",
    });
    expect(passwordErrors({ current: "a", next: "du-dai-12345678", again: "du-dai-12345678" }, "kho.thu")).toEqual({});
  });
  it("lỗi máy chủ đặt đúng ô; lỗi khác thì null", () => {
    const api = (code: string) => new ApiError({ status: 422, code, details: {} });
    expect(serverErrors(api("password_policy"))?.next).toBe("Mật khẩu quá dễ đoán, chọn mật khẩu khác");
    expect(serverErrors(api("wrong_password"))?.current).toBe("Mật khẩu hiện tại không đúng");
    expect(serverErrors(api("internal"))).toBeNull();
  });
});

it("thông tin: tên bắt buộc, email và SĐT bỏ trống được, sai dạng thì báo", () => {
  expect(profileErrors({ displayName: " ", email: "", phone: "" })).toEqual({ displayName: "Nhập tên đầy đủ" });
  expect(profileErrors({ displayName: "A", email: "sai", phone: "12" })).toEqual({
    email: "Email chưa đúng",
    phone: "Số điện thoại chưa đúng",
  });
  expect(profileErrors({ displayName: "A", email: "a@b.vn", phone: "0987 112 233" })).toEqual({});
});
