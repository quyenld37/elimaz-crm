import { expect, it } from "vitest";
import type { WebsiteSettings } from "../pendingApi";
import { EMPTY, clashes, settingsErrors, toRequest } from "./settingsRules";

const s = (more: Partial<WebsiteSettings> = {}): WebsiteSettings => ({ ...EMPTY, version: 3, ...more });

it("để trống hết thì lưu được", () => {
  expect(settingsErrors(s())).toEqual({});
});

it("link phải bắt đầu bằng https", () => {
  for (const bad of [
    "facebook.com/elimaz",
    "http://facebook.com/elimaz",
    "https://",
    "https://a b",
    "javascript:alert(1)",
  ])
    expect(settingsErrors(s({ facebookUrl: bad })).facebookUrl, bad).toBeDefined();
  expect(settingsErrors(s({ facebookUrl: " https://facebook.com/elimaz " }))).toEqual({});
});

it("link Bộ Công Thương phải thuộc online.gov.vn", () => {
  expect(settingsErrors(s({ moitUrl: "https://online.gov.vn/Home/WebDetails/1" }))).toEqual({});
  for (const bad of ["https://online.gov.vn.gia-mao.com/1", "https://xonline.gov.vn/1", "https://elimaz.vn"])
    expect(settingsErrors(s({ moitUrl: bad })).moitUrl, bad).toBeDefined();
});

it("email sai dạng, chữ quá 300 ký tự thì báo", () => {
  expect(settingsErrors(s({ email: "cskh@elimaz" })).email).toBeDefined();
  expect(settingsErrors(s({ email: "cskh@elimaz.vn" }))).toEqual({});
  expect(settingsErrors(s({ address: "a".repeat(301) })).address).toBeDefined();
});

it("gửi đi thì bỏ khoảng trắng hai đầu và kèm bản đang sửa", () => {
  const r = toRequest(s({ hotline: " 1900 1234 " }), 7);
  expect([r.hotline, r.version]).toEqual(["1900 1234", 7]);
});

it("chỉ báo trùng ở ô cả hai người cùng sửa khác nhau", () => {
  const base = s({ hotline: "1", email: "a@a.vn" });
  const fresh = s({ hotline: "2", email: "b@a.vn", address: "Hà Nội" });
  expect(clashes(base, { hotline: "3" }, fresh)).toEqual(["hotline"]);
  expect(clashes(base, { hotline: "2" }, fresh)).toEqual([]);
  expect(clashes(base, { representative: "Linh" }, fresh)).toEqual([]);
});
