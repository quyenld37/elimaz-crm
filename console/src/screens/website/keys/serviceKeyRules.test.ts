// Danh sách quyền trên màn phải đủ và đúng thứ tự như máy chủ (identity.ServiceKeyPermissions): thiếu một quyền thì khóa
// tạo từ màn không thay được khóa website đang dùng.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { KEY_PERMISSIONS, permNames } from "./serviceKeyRules";

it("đủ mọi quyền máy chủ cho khóa giữ, đúng thứ tự", () => {
  const go = readFileSync("../internal/modules/identity/servicekeys.go", "utf8");
  const list = /var ServiceKeyPermissions = \[\]Permission\{([\s\S]*?)\n\}/.exec(go)?.[1] ?? "";
  const server = [...list.matchAll(/^\s*"(web\.[a-z.]+)",/gm)].map((m) => m[1]);
  expect(server.length).toBeGreaterThan(0);
  expect(KEY_PERMISSIONS.map((p) => p.key)).toEqual(server);
});

it("quyền CTV hiện tên tiếng Việt, không hiện mã", () => {
  expect(permNames(["web.affiliate.portal", "web.affiliate.track"])).toEqual([
    "Trang CTV của khách",
    "Ghi lượt bấm link CTV",
  ]);
});
