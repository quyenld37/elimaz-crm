import { describe, expect, it } from "vitest";
import { diffTabs } from "./stocktakeRules";

const line = (variantId: string, counted: number, delta: number) => ({ variantId, counted, delta });

describe("diffTabs", () => {
  it("chia Khớp, Thừa, Thiếu, Thừa thiếu và cộng ba số tổng", () => {
    const d = diffTabs([line("a", 5, 0), line("b", 7, 2), line("c", 1, -3), line("d", 4, 1), line("e", 0, -1)]);
    const ids = (xs: readonly { variantId: string }[]) => xs.map((x) => x.variantId);
    expect(ids(d.tabs.all)).toEqual(["a", "b", "c", "d", "e"]);
    expect(ids(d.tabs.matched)).toEqual(["a"]);
    expect(ids(d.tabs.over)).toEqual(["b", "d"]);
    expect(ids(d.tabs.under)).toEqual(["c", "e"]);
    expect(ids(d.tabs.off)).toEqual(["b", "c", "d", "e"]);
    expect([d.counted, d.over, d.under]).toEqual([17, 3, 4]);
  });

  it("phiếu chưa đếm gì: mọi số bằng 0", () => {
    const d = diffTabs([]);
    expect([d.counted, d.over, d.under, d.tabs.off.length]).toEqual([0, 0, 0, 0]);
  });
});
