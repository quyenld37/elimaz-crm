import { describe, expect, it } from "vitest";
import type { ChannelAccount } from "../../api";
import { pageGroups } from "./platform";

const page = (id: string, name: string, externalId: string): ChannelAccount => ({
  id,
  channel: "pancake",
  externalId,
  name,
  status: "active",
  sendMode: "enabled",
  humanAgentEnabled: false,
  subscribedFields: [],
  version: 1,
});
const PAGES = [page("z", "Shop Zalo", "zl_1"), page("a", "Đầm Dự Tiệc", "1"), page("b", "Bán Sỉ", "2")];
const ids = (text?: string) => pageGroups(PAGES, text).map((g) => [g.platform, g.pages.map((p) => p.id)]);

describe("pageGroups", () => {
  it("xếp trang theo nền tảng, thứ tự nền tảng cố định", () => {
    expect(ids()).toEqual([
      ["facebook", ["a", "b"]],
      ["zalo", ["z"]],
    ]);
  });
  it("tìm không cần dấu, theo tên trang hay tên nền tảng", () => {
    expect(ids(" dam du ")).toEqual([["facebook", ["a"]]]);
    expect(ids("face")).toEqual([["facebook", ["a", "b"]]]);
    expect(ids("không có")).toEqual([]);
  });
});
