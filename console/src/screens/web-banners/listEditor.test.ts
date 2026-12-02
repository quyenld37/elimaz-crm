// Luật thuần của phần dùng chung Banner/Bộ phối: tóm tắt "đổi gì" cho hộp hỏi khi rời trang (W14).
import { describe, expect, it } from "vitest";
import { changeSummary } from "./listEditor";

interface X {
  id: string;
  title?: string;
  pins?: string[];
}
const opts = {
  unit: "Banner",
  norm: (x: X): Record<string, unknown> => ({ title: x.title ?? "", pins: x.pins ?? [] }),
  fields: { title: "tiêu đề", pins: "sản phẩm ghim" },
};

describe("changeSummary", () => {
  it("không đổi gì → 0 thay đổi, câu rỗng", () => {
    const a: X[] = [{ id: "a", title: "x" }];
    expect(changeSummary(a, a, opts)).toEqual({ count: 0, detail: "" });
  });
  it("liệt kê từng banner: sửa trường, xóa, thêm, đổi thứ tự", () => {
    const base: X[] = [{ id: "a", title: "x" }, { id: "b" }, { id: "c" }];
    const draft: X[] = [{ id: "c" }, { id: "a", title: "y", pins: ["p"] }, { id: "d" }];
    const r = changeSummary(base, draft, opts);
    expect(r.detail).toContain("Banner 2: tiêu đề, sản phẩm ghim.");
    expect(r.detail).toContain("Đã xóa Banner 2 (vị trí cũ).");
    expect(r.detail).toContain("Banner 3: thêm mới.");
    expect(r.detail).toContain("Thứ tự đã đổi.");
    expect(r.count).toBe(4);
  });
});
