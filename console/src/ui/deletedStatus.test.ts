import { describe, expect, it } from "vitest";
import { deletedStatusOptions } from "./deletedStatus";

describe("deletedStatusOptions", () => {
  it("chưa tải: không hiện số", () => {
    expect(deletedStatusOptions(undefined)).toEqual([
      { value: "active", label: "Đang dùng" },
      { value: "deleted", label: "Đã xóa" },
    ]);
  });
  it("đã tải: hiện số, kể cả 0", () => {
    expect(deletedStatusOptions(0)[1]?.label).toBe("Đã xóa · 0");
    expect(deletedStatusOptions(12)[1]?.label).toBe("Đã xóa · 12");
  });
});
