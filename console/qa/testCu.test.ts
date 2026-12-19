// Task 720: test vẽ giao diện của bộ cũ (src/ui, màn src/screens chưa chuyển sang khung) bỏ khỏi lệnh chạy; test nghiệp
// vụ (luật, tính tiền, nhãn, hook) vẫn chạy. Danh sách là tệp cố định, không phải mẫu tên, để test của màn mới viết ở
// bước 4 luôn chạy dù đặt tên thế nào.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { configDefaults } from "vitest/config";
import config from "../vite.config.ts";
import { OLD_UI_TESTS } from "./testCu.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

describe("OLD_UI_TESTS", () => {
  it("mỗi tệp còn có thật (task chuyển màn xóa test cũ thì xóa luôn dòng ở đây), không trùng", () => {
    expect(OLD_UI_TESTS.filter((f) => !existsSync(root + f))).toEqual([]);
    expect(new Set(OLD_UI_TESTS).size).toBe(OLD_UI_TESTS.length);
  });

  it("chỉ test vẽ giao diện: tệp .tsx có vẽ bằng Testing Library, hoặc test CSS cũ; không có test luật, hook", () => {
    const notUi = OLD_UI_TESTS.filter((f) => {
      if (f === "src/screens/inventory/m7.css.test.ts") return false;
      return !f.endsWith(".test.tsx") || !readFileSync(root + f, "utf8").includes("@testing-library/react");
    });
    expect(notUi).toEqual([]);
    // Tệp có test hook (renderHook) là test hành vi, giữ lại dù chung tệp với test vẽ (reviewer Task 720: WorkPanel).
    expect(OLD_UI_TESTS.filter((f) => readFileSync(root + f, "utf8").includes("renderHook"))).toEqual([]);
    expect(OLD_UI_TESTS.filter((f) => /Rules|\/use[A-Z]|khung|mau1812|shell\//.test(f))).toEqual([]);
    expect(OLD_UI_TESTS.every((f) => f.startsWith("src/ui/") || f.startsWith("src/screens/"))).toBe(true);
  });

  it("vitest bỏ đúng các tệp đó, giữ mặc định của vitest", () => {
    const exclude = config.test?.exclude ?? [];
    expect(exclude).toEqual([...configDefaults.exclude, ...OLD_UI_TESTS]);
  });
});
