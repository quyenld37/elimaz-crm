// Chữ gợi ý của ô chọn kho (check-ui Task 658): ô chuyển thành ô gõ tìm khi quá SELECT_SEARCH_OVER kho.
import { describe, expect, it } from "vitest";
import { SELECT_SEARCH_OVER } from "../../ui";
import { warehouseSearchHint } from "./WarehouseSelect";

describe("warehouseSearchHint", () => {
  it("ít kho (ô chọn thường): không thêm chữ gợi ý", () => {
    expect(warehouseSearchHint(0)).toBeUndefined();
    expect(warehouseSearchHint(SELECT_SEARCH_OVER)).toBeUndefined();
  });

  it("nhiều kho (ô gõ để tìm): có chữ gợi ý", () => {
    expect(warehouseSearchHint(SELECT_SEARCH_OVER + 1)).toBe("Tìm kho theo tên…");
    expect(warehouseSearchHint(200)).toBe("Tìm kho theo tên…");
  });
});
