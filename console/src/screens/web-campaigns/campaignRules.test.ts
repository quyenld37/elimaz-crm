import { describe, expect, it } from "vitest";
import type { WebCampaign } from "../../api";
import {
  EMPTY_CAMPAIGN,
  draftOf,
  draftErrors,
  enableBlock,
  rowActions,
  scopeText,
  toInput,
  type CampaignDraft,
} from "./campaignRules";
import { vnMoment } from "../../shared/khung";

const saved: WebCampaign = {
  id: "0195f3b2-0000-7000-8000-000000000001",
  name: "Cuối tuần sơ mi",
  percent: 30,
  scope: "categories",
  targetIds: ["dm-1"],
  allowCoupon: false,
  clearance: false,
  appliesTo: "web",
  startsAt: "2026-12-31T17:00:00Z",
  endsAt: "2027-01-03T16:59:00Z",
  state: "draft",
  status: "draft",
  revision: 3,
  linkKey: "0195f3b2",
  path: "/uu-dai/x",
  url: "https://shop.test/uu-dai/x",
  createdAt: "2026-12-28T00:00:00Z",
  updatedAt: "2026-12-28T00:00:00Z",
};
const target = { id: "dm-1", code: "ao-so-mi", name: "Áo sơ mi" };
const draft = (p: Partial<CampaignDraft> = {}): CampaignDraft => ({ ...draftOf(saved, [target]), ...p });
const NOW = Date.parse("2026-12-28T00:00:00Z");

it("scopeText: đủ tên thì ghi tên, danh mục không còn trong shop thì ghi số", () => {
  const c = { scope: "categories" as const, targetIds: ["dm-1", "dm-2"] };
  expect(scopeText({ ...c, targets: [target, { id: "dm-2", code: "dam-cu", name: "Đầm cũ" }] })).toBe(
    "Áo sơ mi, Đầm cũ",
  );
  expect(scopeText({ ...c, targets: [target] })).toBe("2 danh mục");
});

describe("rowActions", () => {
  it("đang bật thì không sửa, không xóa; phải tạm dừng trước", () => {
    for (const s of ["scheduled", "active", "ended"] as const) {
      expect(rowActions(s)).not.toContain("edit");
      expect(rowActions(s)).not.toContain("delete");
      expect(rowActions(s)).toContain("pause");
    }
  });
  it("nháp, tạm dừng thì sửa, xem trước rồi bật, xóa; chưa có link để đăng", () => {
    for (const s of ["draft", "paused"] as const) expect(rowActions(s)).toEqual(["edit", "preview", "delete"]);
    expect(rowActions("active")).toContain("copy");
    expect(rowActions("ended")).not.toContain("copy");
  });
});

describe("giờ Việt Nam", () => {
  it("00:00 ngày 1/1 là 17:00 UTC hôm trước, mở lại ra đúng giờ đã nhập", () => {
    expect(vnMoment("2027-01-01", "00:00")).toBe("2026-12-31T17:00:00.000Z");
    expect(draft()).toMatchObject({ fromDay: "2027-01-01", fromTime: "00:00", toDay: "2027-01-03", toTime: "23:59" });
  });
  it("chưa chọn ngày thì chưa có giờ", () => {
    expect(vnMoment("", "00:00")).toBeNull();
  });
});

describe("enableBlock: đổi bản nào cũng phải xem trước lại", () => {
  const seen = { revision: 3, modelCount: 4, variantCount: 12 };
  it("đúng bản vừa xem thì bật được", () => {
    expect(enableBlock(saved, seen, NOW)).toBeNull();
  });
  it("chưa xem, xem bản cũ, không có sản phẩm, đã quá giờ kết thúc thì chặn", () => {
    expect(enableBlock(saved, null, NOW)).toMatch(/Xem trước/u);
    expect(enableBlock({ ...saved, revision: 4 }, seen, NOW)).toMatch(/Xem trước/u);
    expect(enableBlock(saved, { ...seen, modelCount: 0 }, NOW)).toMatch(/không có sản phẩm/iu);
    expect(enableBlock(saved, seen, Date.parse(saved.endsAt))).toMatch(/kết thúc/u);
  });
});

describe("form", () => {
  it("form trống: mặc định chỉ website, không dùng thêm mã", () => {
    expect(EMPTY_CAMPAIGN).toMatchObject({ appliesTo: "web", allowCoupon: false });
    expect(Object.keys(draftErrors(EMPTY_CAMPAIGN, 50)).sort()).toEqual(["from", "name", "percent", "targets", "to"]);
  });
  it("vượt trần thì ghi mức trần; số lẻ, 0, 100 bị chặn", () => {
    expect(draftErrors(draft({ percent: "51" }), 50).percent).toContain("50%");
    for (const percent of ["0", "100", "12,5", ""]) expect(draftErrors(draft({ percent }), 99).percent).toBeDefined();
    expect(draftErrors(draft({ percent: "50" }), 50)).toEqual({});
  });
  it("kết thúc phải sau bắt đầu; quá 30 mục bị chặn", () => {
    expect(draftErrors(draft({ toDay: "2027-01-01", toTime: "00:00" }), 50).to).toBeDefined();
    const targets = Array.from({ length: 31 }, (_, i) => ({ ...target, id: String(i) }));
    expect(draftErrors(draft({ targets }), 50).targets).toContain("30");
  });
  it("thân gửi: mọi sản phẩm thì không gửi đích; giữ nơi áp", () => {
    expect(toInput(draft({ scope: "all", appliesTo: "all_orders" }))).toEqual({
      name: "Cuối tuần sơ mi",
      percent: 30,
      scope: "all",
      targetIds: [],
      allowCoupon: false,
      clearance: false,
      appliesTo: "all_orders",
      startsAt: "2026-12-31T17:00:00.000Z",
      endsAt: "2027-01-03T16:59:00.000Z",
    });
    expect(toInput(draft()).targetIds).toEqual(["dm-1"]);
  });
});
