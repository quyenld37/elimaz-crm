// SĐT bị che (thiếu quyền xem SĐT): số có dấu * không bao giờ được gửi lên máy chủ.
import { describe, expect, it } from "vitest";
import { isMasked, phonePatch } from "./phone";

describe("isMasked", () => {
  it("nhận ra số bị che", () => {
    expect(isMasked("******1234")).toBe(true);
    expect(isMasked("0900001234")).toBe(false);
  });
});

describe("phonePatch", () => {
  it("chưa gõ lại: thân gửi đi không có khóa phone", () => {
    expect(phonePatch("******1234", "******1234")).not.toHaveProperty("phone");
    expect(phonePatch("******1234", "")).not.toHaveProperty("phone");
  });
  it("còn dấu * (gõ dở trên số che) thì không gửi", () => {
    expect(phonePatch("******1234", "******12345")).not.toHaveProperty("phone");
    expect(phonePatch("0900001234", "******1234")).not.toHaveProperty("phone");
  });
  it("gõ số mới thì gửi số đó", () => {
    expect(phonePatch("******1234", "0900005678")).toEqual({ phone: "0900005678" });
    expect(phonePatch("0900001234", "0900001234")).toEqual({ phone: "0900001234" });
  });
});
