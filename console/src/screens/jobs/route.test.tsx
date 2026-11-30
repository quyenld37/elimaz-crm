// Màn Việc nền tự đăng ký đúng đường, quyền, chỗ trên menu (quy ước chung ở src/app/screens.test.tsx).
import { expect, it } from "vitest";
import { routeRows } from "../../app/routeTestkit";
import { screens } from "./route";

it("route.tsx khai đúng path, nhãn, nhóm, quyền, trang ẩn, also, order", () => {
  expect(routeRows(screens)).toEqual([
    ["/he-thong/viec-nen", "Việc nền", "Hệ thống", "platform.jobs.manage", false, [], 25],
  ]);
});
