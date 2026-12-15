import { describe, expect, it } from "vitest";
import { placeBelowOrAbove } from "./useFloating";

describe("placeBelowOrAbove", () => {
  it("đủ chỗ dưới: mở xuống, sát dưới khung 4px", () => {
    expect(placeBelowOrAbove({ top: 100, bottom: 140 }, 200, 800)).toEqual({ top: 144, maxHeight: 648 });
  });
  it("dòng cuối màn: dưới thiếu, trên nhiều hơn → lật lên, đáy danh sách sát trên khung", () => {
    const p = placeBelowOrAbove({ top: 700, bottom: 740 }, 200, 800);
    expect(p.top).toBe(700 - 4 - 200);
    expect(p.maxHeight).toBe(688);
  });
  it("hai phía đều thiếu: chọn phía rộng hơn, giới hạn chiều cao để cuộn trong danh sách", () => {
    const p = placeBelowOrAbove({ top: 150, bottom: 190 }, 500, 400);
    expect(p).toEqual({ top: 194, maxHeight: 198 });
  });
});
