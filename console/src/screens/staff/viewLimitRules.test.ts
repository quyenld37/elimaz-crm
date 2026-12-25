import { describe, expect, it } from "vitest";
import type { ViewLimits } from "./pendingApi";
import { ADVANCED_GROUPS, buildLimits, draftOf, errorsOf, parseDays } from "./viewLimitRules";

const LIMITS: ViewLimits = {
  ownOrders: true,
  ownOrdersDays: 30,
  byRole: { stock_keeper: { on: true, days: null }, sales: { on: false, days: 7 } },
  salesAssignedOnly: true,
  openOtherOrders: false,
  version: 4,
};

describe("số ngày được xem", () => {
  it.each([
    ["", null],
    ["  ", null],
    ["1", 1],
    [" 30 ", 30],
    ["3650", 3650],
  ])("%j hợp lệ", (text, days) => {
    expect(parseDays(text)).toEqual({ ok: true, days });
  });

  it.each(["0", "-1", "abc", "1.5", "1,5", "3.650", "3651", "1e2"])("%j sai", (text) => {
    expect(parseDays(text)).toEqual({ ok: false });
  });
});

describe("Cài đặt nâng cao", () => {
  it("15 nhóm như Nhanh, hai nhóm khóa, không có Giám đốc", () => {
    expect(ADVANCED_GROUPS).toHaveLength(15);
    expect(ADVANCED_GROUPS.filter((g) => g.key === null).map((g) => g.name)).toEqual([
      "Thành viên bình thường",
      "Nhập liệu website",
    ]);
    expect(ADVANCED_GROUPS.map((g) => g.key)).not.toContain("director");
  });

  it("mở ra rồi lưu ngay không đổi gì của bản đã lưu", () => {
    expect(buildLimits(LIMITS, draftOf(LIMITS))).toEqual(LIMITS);
  });

  it("sửa thì gửi đúng khóa nhóm; nhóm tắt và trống không gửi; công tắc chính giữ nguyên", () => {
    const draft = draftOf(LIMITS);
    draft.common = "";
    draft.roles.stock_keeper = { on: false, days: "" };
    draft.roles.cs = { on: true, days: "3" };
    expect(buildLimits(LIMITS, draft)).toEqual({
      ...LIMITS,
      ownOrdersDays: null,
      byRole: { sales: { on: false, days: 7 }, cs: { on: true, days: 3 } },
    });
  });

  it("lỗi nằm đúng ô; còn lỗi thì không dựng thân gửi đi", () => {
    const draft = draftOf(LIMITS);
    draft.common = "0";
    draft.roles.cs = { on: false, days: "x" };
    expect(Object.keys(errorsOf(draft))).toEqual(["", "cs"]);
    expect(buildLimits(LIMITS, draft)).toBeNull();
  });
});
