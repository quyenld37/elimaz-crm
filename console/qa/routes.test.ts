// Danh sách route của console (Task 634): đọc tĩnh src/screens/*/route.tsx.
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { QA_ID, listRoutes } from "./routes.ts";

const screensDir = fileURLToPath(new URL("../src/screens", import.meta.url));
const all = listRoutes(screensDir);

describe("listRoutes", () => {
  it("đọc mọi route của các màn, kèm nhóm là tên thư mục màn; tham số :x thay bằng mã giả", () => {
    expect(all.length).toBeGreaterThan(80);
    expect(all).toContainEqual({ path: "/don", url: "/don", group: "don" });
    expect(all).toContainEqual({ path: "/don/:id", url: `/don/${QA_ID}`, group: "don" });
    expect(all.every((r) => !r.url.includes(":"))).toBe(true);
  });
});
