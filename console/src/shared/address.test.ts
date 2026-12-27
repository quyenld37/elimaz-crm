import { expect, test } from "vitest";
import { addressText, newAreaText } from "./address";

const now = { line: "12 Trần Đăng Ninh", wardName: "Phường Nghĩa Đô", provinceName: "Thành phố Hà Nội" };
const oldArea = {
  wardCode: "00166",
  wardName: "Phường Dịch Vọng",
  districtCode: "005",
  districtName: "Quận Cầu Giấy",
  provinceCode: "01",
  provinceName: "Thành phố Hà Nội",
};

test("địa chỉ hiện như khách đọc, địa chỉ mới chỉ thêm khi có địa chỉ cũ", () => {
  expect(addressText(now)).toBe("12 Trần Đăng Ninh, Phường Nghĩa Đô, Thành phố Hà Nội");
  expect(newAreaText(now)).toBe("");
  expect(addressText({ ...now, oldArea })).toBe("12 Trần Đăng Ninh, Phường Dịch Vọng, Quận Cầu Giấy, Thành phố Hà Nội");
  expect(newAreaText({ ...now, oldArea })).toBe("Phường Nghĩa Đô, Thành phố Hà Nội");
  expect(addressText(undefined)).toBe("");
});
